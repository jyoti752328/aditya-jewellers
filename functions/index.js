const {onCall,HttpsError}=require("firebase-functions/v2/https");
const {initializeApp}=require("firebase-admin/app");
const {getAuth}=require("firebase-admin/auth");
const {getFirestore,FieldValue}=require("firebase-admin/firestore");
initializeApp();const db=getFirestore();const ADMIN_UID="XfGHOAvHmgaJiMgZcf989LoMQE22";

exports.autoLinkOfflineMember=onCall({region:"asia-south1",maxInstances:10},async(request)=>{
 if(!request.auth)throw new HttpsError("unauthenticated","Please verify your mobile number first.");
 const uid=request.auth.uid,verified=request.auth.token.phone_number||"";
 if(!/^\+91[0-9]{10}$/.test(verified))throw new HttpsError("permission-denied","Verified Indian mobile number not found.");
 const phone=verified.slice(3),userRef=db.collection("users").doc(uid),userSnap=await userRef.get();
 if(!userSnap.exists||userSnap.data().role!=="member"||String(userSnap.data().phone||"")!==phone)throw new HttpsError("permission-denied","Registered member profile does not match the verified mobile.");
 const userData=userSnap.data();
 if(userData.linkedOfflineMemberId)return {status:"already_linked",memberId:userData.memberId||null};
 if(userData.status!=="pending"||userData.memberId) return {status:"not_eligible"};
 const existingUsers=await db.collection("users").where("phone","==",phone).limit(3).get();
 if(existingUsers.size!==1||existingUsers.docs[0].id!==uid)throw new HttpsError("failed-precondition","More than one registered profile uses this mobile. Admin review required.");
 const offlineSnap=await db.collection("offlineMembers").where("phone","==",phone).limit(3).get();
 if(offlineSnap.empty)return {status:"no_offline_profile"};
 if(offlineSnap.size!==1)return {status:"needs_admin_review",reason:"multiple_offline_profiles"};
 const offlineDoc=offlineSnap.docs[0],m=offlineDoc.data(),offlineId=offlineDoc.id;
 if(m.status==="linked"&&m.linkedUid&&m.linkedUid!==uid)throw new HttpsError("failed-precondition","This offline profile is already linked to another account.");
 if(m.status==="linked"&&m.linkedUid===uid)return {status:"already_linked",memberId:m.memberId||null};
 if(!m.memberId||typeof m.memberId!=="string")throw new HttpsError("failed-precondition","Offline profile has no Member ID. Admin review required.");
 const [sameOfflineIds,sameUserIds]=await Promise.all([
  db.collection("offlineMembers").where("memberId","==",m.memberId).get(),
  db.collection("users").where("memberId","==",m.memberId).get()
 ]);
 if(sameOfflineIds.docs.some(d=>d.id!==offlineId)||sameUserIds.docs.some(d=>d.id!==uid))throw new HttpsError("failed-precondition","This Member ID is used by another profile. Admin review required.");
 const priorMemberships=await userRef.collection("memberships").get();
 if(!priorMemberships.empty)return {status:"not_eligible"};
 const membershipSnap=await offlineDoc.ref.collection("memberships").get();
 const oldMemberships=membershipSnap.docs.map(d=>({id:d.id,...d.data()}));
 if(m.groupId&&!oldMemberships.some(x=>(x.groupId||x.id)===m.groupId)){
  oldMemberships.push({id:m.groupId,groupId:m.groupId,groupName:m.groupName,memberId:m.memberId,shares:m.shares,luckyNumbers:m.luckyNumbers||[],monthlyAmount:m.monthlyAmount});
 }
 const groupIdMap={},groupNameMap={},resolved=[];
 for(const x of oldMemberships){
  const oldId=String(x.groupId||x.id||""),oldName=String(x.groupName||"").trim(),shares=Number(x.shares||1);
  const lucky=Array.isArray(x.luckyNumbers)?x.luckyNumbers.map(String):[];
  if(!oldId||!x.memberId||!Number.isInteger(shares)||shares<1||lucky.length!==shares)throw new HttpsError("failed-precondition","An Offline Group membership is incomplete. Admin review required.");
  let targetId=oldId,groupSnap=await db.collection("groups").doc(oldId).get();
  if(!groupSnap.exists){
   if(!oldName)throw new HttpsError("failed-precondition","Old Group is missing and has no name for safe matching.");
   const matches=await db.collection("groups").where("name","==",oldName).limit(2).get();
   if(matches.size!==1)throw new HttpsError("failed-precondition",matches.empty?"Old Group "+oldName+" is missing. Admin review required.":"More than one current Group matches "+oldName+". Admin review required.");
   groupSnap=matches.docs[0];targetId=groupSnap.id;
  }
  const currentName=String(groupSnap.data().name||targetId);
  if(resolved.some(y=>y.groupId===targetId))throw new HttpsError("failed-precondition","Two Offline Group records resolve to the same current Group. Admin review required.");
  groupIdMap[oldId]=targetId;groupNameMap[targetId]=currentName;
  resolved.push({...x,groupId:targetId,groupName:currentName,shares,luckyNumbers:lucky});
 }
 for(const x of resolved){
  const wanted=new Set(x.luckyNumbers.map(n=>String(Number(n))));
  const [assigned,offlineAssigned]=await Promise.all([
   db.collectionGroup("memberships").where("groupId","==",x.groupId).get(),
   db.collection("offlineMembers").where("groupId","==",x.groupId).get()
  ]);
  for(const d of assigned.docs){
   const parent=d.ref.parent.parent;
   if(parent&&parent.id===offlineId&&parent.parent.id==="offlineMembers")continue;
   const nums=(d.data().luckyNumbers||[]).map(n=>String(Number(n)));
   if(nums.some(n=>wanted.has(n)))throw new HttpsError("failed-precondition","A Lucky Number from this Offline profile is already assigned to another member in Group "+x.groupName+". Admin review required.");
  }
  for(const d of offlineAssigned.docs){
   if(d.id===offlineId)continue;
   const nums=(d.data().luckyNumbers||[]).map(n=>String(Number(n)));
   if(nums.some(n=>wanted.has(n)))throw new HttpsError("failed-precondition","A Lucky Number from this Offline profile is already assigned to another Offline member in Group "+x.groupName+". Admin review required.");
  }
 }
 const paymentSnap=await db.collection("offlinePayments").where("offlineMemberId","==",offlineId).get();
 const paymentDocs=paymentSnap.docs;
 for(const d of paymentDocs){
  const p=d.data();
  if(!p.groupId||!p.amount||!p.receiptNo||!p.paymentDate||!p.paymentMonth||!groupIdMap[p.groupId])throw new HttpsError("failed-precondition","An Offline payment is missing required details or its Group cannot be matched. Admin review required.");
 }
 for(let start=0;start<paymentDocs.length;start+=400){
  const part=paymentDocs.slice(start,start+400),batch=db.batch();
  for(const source of part){
   const p=source.data(),dest=db.collection("payments").doc(source.id),old=await dest.get();
   const mappedId=groupIdMap[p.groupId],mappedName=groupNameMap[mappedId];
   if(old.exists){
    const v=old.data();
    if(v.offlinePaymentId!==source.id||v.memberUid!==uid||v.receiptNo!==p.receiptNo||v.groupId!==mappedId)throw new HttpsError("already-exists","Payment ID collision for receipt "+p.receiptNo+". Offline records remain unchanged; Admin review required.");
   }else{
    batch.set(dest,{memberUid:uid,memberName:m.name,phone,memberId:m.memberId,groupId:mappedId,groupName:mappedName,shares:p.shares,luckyNumbers:p.luckyNumbers||[],amount:p.amount,paymentDate:p.paymentDate,paymentMonth:p.paymentMonth,monthAllocations:Array.isArray(p.monthAllocations)?p.monthAllocations:[],transactionId:p.transactionId||"",receiptNo:p.receiptNo,isTest:!!p.isTest,createdBy:p.createdBy||ADMIN_UID,createdAt:p.createdAt||FieldValue.serverTimestamp(),linkedFromOffline:true,offlinePaymentId:source.id});
   }
  }
  await batch.commit();
  for(const source of part){
   const p=source.data(),v=(await db.collection("payments").doc(source.id).get()).data();
   if(!v||v.offlinePaymentId!==source.id||v.memberUid!==uid||v.receiptNo!==p.receiptNo||v.groupId!==groupIdMap[p.groupId])throw new HttpsError("data-loss","Payment verification failed for receipt "+p.receiptNo+". Offline archive is retained; ask Admin to review.");
  }
 }
 const batch=db.batch();
 batch.set(userRef,{name:m.name,phone,memberId:m.memberId,role:"member",status:"active",linkedOfflineMemberId:offlineId,linkedAt:FieldValue.serverTimestamp(),offlineLinkPaymentCount:paymentDocs.length},{merge:true});
 for(const x of resolved){
  batch.set(userRef.collection("memberships").doc(x.groupId),{groupId:x.groupId,groupName:x.groupName,memberId:x.memberId,shares:x.shares,monthlyAmount:Number(x.monthlyAmount||x.shares*3000),luckyNumbers:x.luckyNumbers,status:"active",assignedAt:x.assignedAt||FieldValue.serverTimestamp(),assignedBy:x.assignedBy||ADMIN_UID,linkedFromOffline:true},{merge:true});
 }
 batch.update(offlineDoc.ref,{status:"linked",linkedUid:uid,linkedAt:FieldValue.serverTimestamp(),linkedPaymentCount:paymentDocs.length,linkCompleted:true});
 await batch.commit();
 return {status:"linked",memberId:m.memberId,paymentsCopied:paymentDocs.length,groupsLinked:resolved.length};
});

exports.activateInvitedMember=onCall({region:"asia-south1",maxInstances:5},async(request)=>{
 if(!request.auth)throw new HttpsError("unauthenticated","Verify mobile OTP first.");
 const phone=request.auth.token.phone_number;
 if(!phone||!/^\+91[0-9]{10}$/.test(phone))throw new HttpsError("permission-denied","Verified Indian mobile number not found.");
 const {inviteToken,password}=request.data||{};
 if(typeof inviteToken!=="string"||!/^[a-f0-9]{48}$/.test(inviteToken))throw new HttpsError("invalid-argument","Invalid activation link.");
 if(typeof password!=="string"||password.length<6||password.length>128)throw new HttpsError("invalid-argument","Password must be 6–128 characters.");
 const inviteRef=db.collection("memberInvites").doc(inviteToken),snap=await inviteRef.get();
 if(!snap.exists)throw new HttpsError("not-found","Activation link not found.");
 const inv=snap.data();
 if(inv.status!=="unused"||!inv.expiresAt||inv.expiresAt.toDate()<new Date())throw new HttpsError("failed-precondition","Activation link expired or already used.");
 if(inv.phone!==phone.slice(3))throw new HttpsError("permission-denied","Verified mobile does not match Admin invitation.");
 const profiles=await db.collection("users").where("phone","==",inv.phone).limit(2).get();
 if(profiles.size>1)throw new HttpsError("failed-precondition","Duplicate member profiles. Contact Admin.");
 let uid;const email=inv.phone+"@adityajewellers.in";
 if(!profiles.empty){uid=profiles.docs[0].id;await getAuth().updateUser(uid,{password});}
 else{const user=await getAuth().createUser({email,password,displayName:inv.name,disabled:false});uid=user.uid;}
 const userRef=db.collection("users").doc(uid),membershipRef=userRef.collection("memberships").doc(inv.groupId);
 await db.runTransaction(async tx=>{
  const fresh=await tx.get(inviteRef);
  if(!fresh.exists||fresh.data().status!=="unused"||fresh.data().expiresAt.toDate()<new Date())throw new HttpsError("aborted","Activation link already used.");
  const v=fresh.data();
  tx.set(userRef,{name:v.name,phone:v.phone,memberId:v.memberId,role:"member",status:"active",createdAt:FieldValue.serverTimestamp(),invitedByAdmin:true,inviteToken},{merge:true});
  tx.set(membershipRef,{groupId:v.groupId,groupName:v.groupName,shares:v.shares,luckyNumbers:v.luckyNumbers,status:"active",assignedAt:FieldValue.serverTimestamp(),assignedBy:v.createdBy,inviteToken},{merge:true});
  tx.update(inviteRef,{status:"used",redeemedBy:uid,redeemedAt:FieldValue.serverTimestamp()});
 });
 return {customToken:await getAuth().createCustomToken(uid),memberId:inv.memberId};
});

exports.adminDeleteMemberAccount=onCall({region:"asia-south1",maxInstances:5},async(request)=>{
 if(!request.auth||request.auth.uid!==ADMIN_UID)throw new HttpsError("permission-denied","Only the authorized Admin can delete member accounts.");
 const uid=request.data&&request.data.uid;
 if(typeof uid!=="string"||!uid||uid===ADMIN_UID)throw new HttpsError("invalid-argument","Invalid member account.");
 if(uid.startsWith("offline:")){
  const offlineId=uid.slice(8),ref=db.collection("offlineMembers").doc(offlineId),snap=await ref.get();
  if(!snap.exists)throw new HttpsError("not-found","Offline member profile not found.");
  const [payments,dayBook]=await Promise.all([
   db.collection("offlinePayments").where("offlineMemberId","==",offlineId).get(),
   db.collection("dayBookEntries").where("offlineMemberId","==",offlineId).get()
  ]);
  const batch=db.batch();
  for(const q of [payments,dayBook])q.docs.forEach(d=>batch.delete(d.ref));
  await batch.commit();
  await db.recursiveDelete(ref);
  return {success:true,deletedOfflineMemberId:offlineId,deletedPaymentRecords:payments.size,deletedDayBookEntries:dayBook.size,recordsDeleted:true};
 }
 const userRef=db.collection("users").doc(uid),userSnap=await userRef.get();
 if(!userSnap.exists)throw new HttpsError("not-found","Member profile not found.");
 const member=userSnap.data();
 if(member.role!=="member")throw new HttpsError("permission-denied","Only member accounts can be deleted.");
 const linkedOfflineId=typeof member.linkedOfflineMemberId==="string"?member.linkedOfflineMemberId:null;
 let offlineRef=null,offlineSnap=null,offlinePayments={docs:[],size:0},offlineDayBook={docs:[],size:0};
 if(linkedOfflineId){
  offlineRef=db.collection("offlineMembers").doc(linkedOfflineId);
  offlineSnap=await offlineRef.get();
  if(offlineSnap.exists&&offlineSnap.data().linkedUid&&offlineSnap.data().linkedUid!==uid)
   throw new HttpsError("failed-precondition","The linked Offline profile belongs to another account. No records were deleted.");
  [offlinePayments,offlineDayBook]=await Promise.all([
   db.collection("offlinePayments").where("offlineMemberId","==",linkedOfflineId).get(),
   db.collection("dayBookEntries").where("offlineMemberId","==",linkedOfflineId).get()
  ]);
 }
 const [payments,dayBook,requests,invites,coupons,winners,investmentPlans,investmentRequests]=await Promise.all([
  db.collection("payments").where("memberUid","==",uid).get(),
  db.collection("dayBookEntries").where("memberUid","==",uid).get(),
  db.collection("paymentRequests").where("memberUid","==",uid).get(),
  db.collection("memberInvites").where("redeemedBy","==",uid).get(),
  db.collection("coupons").where("memberUid","==",uid).get(),
  db.collection("drawwinners").where("winnerUid","==",uid).get(),
  db.collection("investmentPlans").where("ownerUid","==",uid).get(),
  db.collection("investmentPaymentRequests").where("ownerUid","==",uid).get()
 ]);
 const deleteDocs=[...payments.docs,...dayBook.docs,...requests.docs,...coupons.docs,...winners.docs,...offlinePayments.docs,...offlineDayBook.docs,...investmentPlans.docs,...investmentRequests.docs];
 for(let i=0;i<deleteDocs.length;i+=400){
  const batch=db.batch();
  deleteDocs.slice(i,i+400).forEach(d=>batch.delete(d.ref));
  await batch.commit();
 }
 if(invites.size){
  for(let i=0;i<invites.docs.length;i+=400){
   const batch=db.batch();
   invites.docs.slice(i,i+400).forEach(d=>batch.update(d.ref,{status:"cancelled",redeemedBy:FieldValue.delete(),redeemedAt:FieldValue.delete(),cancelledAt:FieldValue.serverTimestamp()}));
   await batch.commit();
  }
 }
 if(offlineRef&&offlineSnap&&offlineSnap.exists)await db.recursiveDelete(offlineRef);
 await db.recursiveDelete(userRef);
 try{await getAuth().deleteUser(uid);}catch(e){if(e.code!=="auth/user-not-found")throw e;}
 return {success:true,deletedUid:uid,deletedPaymentRecords:payments.size+offlinePayments.size,deletedDayBookEntries:dayBook.size+offlineDayBook.size,deletedRequests:requests.size+investmentRequests.size,deletedCoupons:coupons.size,deletedDrawRecords:winners.size,deletedInvestmentPlans:investmentPlans.size,deletedOfflineMemberId:linkedOfflineId,offlineArchiveDeleted:!!(offlineRef&&offlineSnap&&offlineSnap.exists),recordsDeleted:true};
});

exports.requestPasswordReset=onCall({region:"asia-south1",maxInstances:5},async(request)=>{
 const phone=request.data&&request.data.phone;
 if(typeof phone!=="string"||!/^\d{10}$/.test(phone))throw new HttpsError("invalid-argument","Enter a valid 10-digit mobile number.");
 const throttleRef=db.collection("passwordResetThrottle").doc(phone);
 const now=Date.now();
 const throttle=await throttleRef.get();
 if(throttle.exists&&throttle.data().lastRequestedAt&&now-throttle.data().lastRequestedAt.toMillis()<15*60*1000){
  return {accepted:true};
 }
 const matches=await db.collection("users").where("phone","==",phone).limit(2).get();
 if(matches.size===1&&matches.docs[0].data().role==="member"){
  const u=matches.docs[0],existing=await db.collection("passwordResetRequests").where("uid","==",u.id).where("status","==","pending").limit(1).get();
  if(existing.empty){
   await db.collection("passwordResetRequests").add({uid:u.id,phone,memberName:u.data().name||"Member",status:"pending",requestedAt:FieldValue.serverTimestamp()});
  }
 }
 await throttleRef.set({lastRequestedAt:FieldValue.serverTimestamp()},{merge:true});
 return {accepted:true};
});

exports.adminResetMemberPassword=onCall({region:"asia-south1",maxInstances:5},async(request)=>{
 if(!request.auth||request.auth.uid!==ADMIN_UID)throw new HttpsError("permission-denied","Only the authorized Admin can approve password resets.");
 const {requestId,password}=request.data||{};
 if(typeof requestId!=="string"||!requestId||typeof password!=="string"||password.length<6||password.length>128)throw new HttpsError("invalid-argument","Choose a password between 6 and 128 characters.");
 const ref=db.collection("passwordResetRequests").doc(requestId),snap=await ref.get();
 if(!snap.exists||snap.data().status!=="pending")throw new HttpsError("not-found","Pending password reset request not found.");
 const v=snap.data(),user=await getAuth().getUser(v.uid);
 if(user.uid===ADMIN_UID)throw new HttpsError("permission-denied","Admin password cannot be reset through member requests.");
 await getAuth().updateUser(v.uid,{password});
 await ref.update({status:"completed",completedAt:FieldValue.serverTimestamp(),completedBy:request.auth.uid});
 return {success:true};
});


exports.adminUpdateMemberMobile=onCall({region:"asia-south1",maxInstances:5},async(request)=>{
 if(!request.auth||request.auth.uid!==ADMIN_UID)throw new HttpsError("permission-denied","Only the authorized Admin can change member login mobile numbers.");
 const {uid,phone}=request.data||{};
 if(typeof uid!=="string"||!uid||uid===ADMIN_UID||typeof phone!=="string"||!/^\\d{10}$/.test(phone))throw new HttpsError("invalid-argument","Provide a valid member UID and 10-digit mobile number.");
 const ref=db.collection("users").doc(uid),snap=await ref.get();
 if(!snap.exists||snap.data().role!=="member")throw new HttpsError("not-found","Member profile not found.");
 const old=String(snap.data().phone||"");
 if(old===phone)return {success:true,unchanged:true};
 const duplicate=await db.collection("users").where("phone","==",phone).limit(1).get();
 if(!duplicate.empty&&duplicate.docs[0].id!==uid)throw new HttpsError("already-exists","This mobile number is already assigned to another member.");
 const email=phone+"@adityajewellers.in";
 try{await getAuth().getUserByEmail(email);throw new HttpsError("already-exists","This mobile number is already linked to another login account.");}
 catch(e){if(e instanceof HttpsError)throw e;if(e.code!=="auth/user-not-found")throw e;}
 const authUser=await getAuth().getUser(uid);
 const oldEmail=authUser.email,oldPhone=authUser.phoneNumber;
 await getAuth().updateUser(uid,{email,phoneNumber:"+91"+phone});
 try{
  await ref.update({phone,updatedAt:FieldValue.serverTimestamp(),updatedBy:request.auth.uid});
 }catch(e){
  await getAuth().updateUser(uid,{email:oldEmail||undefined,phoneNumber:oldPhone||undefined}).catch(()=>{});
  throw e;
 }
 return {success:true,phone,loginEmail:email};
});

exports.adminArchiveMemberAccount=onCall({region:"asia-south1",maxInstances:5},async(request)=>{
 if(!request.auth||request.auth.uid!==ADMIN_UID)throw new HttpsError("permission-denied","Only the authorized Admin can archive member accounts.");
 const uid=request.data&&request.data.uid;
 if(typeof uid!=="string"||!uid||uid===ADMIN_UID)throw new HttpsError("invalid-argument","Invalid member account.");
 const ref=db.collection("users").doc(uid),snap=await ref.get();
 if(!snap.exists||snap.data().role!=="member")throw new HttpsError("not-found","Member profile not found.");
 if(snap.data().status==="archived")return {success:true,alreadyArchived:true};
 const memberships=await ref.collection("memberships").get();
 const batch=db.batch();
 batch.update(ref,{status:"archived",archivedAt:FieldValue.serverTimestamp(),archivedBy:request.auth.uid});
 memberships.docs.forEach(d=>{const v=d.data();if((v.status||"active")==="active")batch.update(d.ref,{status:"inactive",archivedBy:uid,archivedPreviousStatus:v.status||"active",archivedAt:FieldValue.serverTimestamp()});});
 await batch.commit();
 await getAuth().updateUser(uid,{disabled:true});
 return {success:true,archivedUid:uid,pausedMemberships:memberships.size};
});

exports.adminRestoreMemberAccount=onCall({region:"asia-south1",maxInstances:5},async(request)=>{
 if(!request.auth||request.auth.uid!==ADMIN_UID)throw new HttpsError("permission-denied","Only the authorized Admin can restore member accounts.");
 const uid=request.data&&request.data.uid;
 if(typeof uid!=="string"||!uid||uid===ADMIN_UID)throw new HttpsError("invalid-argument","Invalid member account.");
 const ref=db.collection("users").doc(uid),snap=await ref.get();
 if(!snap.exists||snap.data().role!=="member"||snap.data().status!=="archived")throw new HttpsError("failed-precondition","Archived member profile not found.");
 const memberships=await ref.collection("memberships").get();
 const batch=db.batch();
 batch.update(ref,{status:"active",restoredAt:FieldValue.serverTimestamp(),restoredBy:request.auth.uid,archivedAt:FieldValue.delete(),archivedBy:FieldValue.delete()});
 let restored=0;
 memberships.docs.forEach(d=>{const v=d.data();if(v.archivedBy===uid){batch.update(d.ref,{status:v.archivedPreviousStatus||"active",restoredAt:FieldValue.serverTimestamp(),archivedBy:FieldValue.delete(),archivedPreviousStatus:FieldValue.delete(),archivedAt:FieldValue.delete()});restored++;}});
 await batch.commit();
 await getAuth().updateUser(uid,{disabled:false});
 return {success:true,restoredUid:uid,restoredMemberships:restored};
});

exports.adminDeletePayment=onCall({region:"asia-south1",maxInstances:5},async(request)=>{
 if(!request.auth||request.auth.uid!==ADMIN_UID)throw new HttpsError("permission-denied","Only the authorized Admin can delete payments.");
 const {paymentId,collection}=request.data||{};
 if(typeof paymentId!=="string"||!paymentId||!["payments","offlinePayments"].includes(collection))throw new HttpsError("invalid-argument","Select a valid payment record.");
 const ref=db.collection(collection).doc(paymentId),snap=await ref.get();
 if(!snap.exists)throw new HttpsError("not-found","Payment record not found.");
 const linked=await db.collection("dayBookEntries").where("paymentPath","==",ref.path).get();
 const batch=db.batch();batch.delete(ref);linked.docs.forEach(d=>batch.delete(d.ref));
 await batch.commit();
 return {success:true,deletedPaymentId:paymentId,deletedDayBookEntries:linked.size};
});
