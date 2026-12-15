const {onCall,HttpsError}=require("firebase-functions/v2/https");
const {initializeApp}=require("firebase-admin/app");
const {getAuth}=require("firebase-admin/auth");
const {getFirestore,FieldValue}=require("firebase-admin/firestore");
const {onSchedule}=require("firebase-functions/v2/scheduler");
const {defineString}=require("firebase-functions/params");
const {GoogleAuth}=require("google-auth-library");
const FIRESTORE_BACKUP_BUCKET=defineString("FIRESTORE_BACKUP_BUCKET");
initializeApp();const db=getFirestore();const ADMIN_UID="XfGHOAvHmgaJiMgZcf989LoMQE22";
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
 const [payments,dayBook,requests,invites,coupons,winners]=await Promise.all([
  db.collection("payments").where("memberUid","==",uid).get(),
  db.collection("dayBookEntries").where("memberUid","==",uid).get(),
  db.collection("paymentRequests").where("memberUid","==",uid).get(),
  db.collection("memberInvites").where("redeemedBy","==",uid).get(),
  db.collection("coupons").where("memberUid","==",uid).get(),
  db.collection("drawwinners").where("winnerUid","==",uid).get()
 ]);
 const batch=db.batch();
 for(const q of [payments,dayBook,requests,coupons,winners])q.docs.forEach(d=>batch.delete(d.ref));
 invites.docs.forEach(d=>batch.update(d.ref,{status:"cancelled",redeemedBy:FieldValue.delete(),redeemedAt:FieldValue.delete(),cancelledAt:FieldValue.serverTimestamp()}));
 await batch.commit();
 await db.recursiveDelete(userRef);
 try{await getAuth().deleteUser(uid);}catch(e){if(e.code!=="auth/user-not-found")throw e;}
 return {success:true,deletedUid:uid,deletedPaymentRecords:payments.size,deletedDayBookEntries:dayBook.size,deletedRequests:requests.size,deletedCoupons:coupons.size,deletedDrawRecords:winners.size,recordsDeleted:true};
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


// Firestore backup: managed export preserves Firestore-native values and document structure.
// Configure a private Cloud Storage bucket in FIRESTORE_BACKUP_BUCKET before deployment.
// The Functions runtime service account needs Datastore Import Export Admin and Storage Object Creator.
async function startManagedFirestoreExport(){
 const bucket=String(FIRESTORE_BACKUP_BUCKET.value()||"").trim();
 if(!bucket||bucket.includes("/")||bucket.includes("gs://"))throw new Error("Set FIRESTORE_BACKUP_BUCKET to the name of a private Google Cloud Storage bucket.");
 const projectId=process.env.GCLOUD_PROJECT||process.env.GCP_PROJECT;
 if(!projectId)throw new Error("Firebase project ID is unavailable in this runtime.");
 const now=new Date(),stamp=now.toISOString().replace(/[-:]/g,"").replace(/\.\d{3}Z$/,"Z");
 const outputUriPrefix="gs://"+bucket+"/firestore-backups/"+stamp;
 const auth=new GoogleAuth({scopes:["https://www.googleapis.com/auth/cloud-platform"]});
 const client=await auth.getClient();
 const url="https://firestore.googleapis.com/v1/projects/"+projectId+"/databases/(default):exportDocuments";
 const response=await client.request({url,method:"POST",data:{outputUriPrefix,collectionIds:[]}});
 const operation=response.data&&response.data.name;
 if(!operation)throw new Error("Firestore export did not return an operation name.");
 console.log("Firestore backup export started",JSON.stringify({operation,outputUriPrefix,projectId}));
 return {operation,outputUriPrefix,projectId};
}

exports.scheduledFirestoreBackup=onSchedule({
 schedule:"0 2 * * *",
 timeZone:"Asia/Kolkata",
 region:"asia-south1",
 timeoutSeconds:540,
 memory:"512MiB",
 maxInstances:1
},async()=>{
 const result=await startManagedFirestoreExport();
 console.log("Scheduled Firestore backup accepted",JSON.stringify(result));
});

exports.adminRunFirestoreBackup=onCall({region:"asia-south1",maxInstances:1},async(request)=>{
 if(!request.auth||request.auth.uid!==ADMIN_UID)throw new HttpsError("permission-denied","Only the authorized Admin can start a Firestore backup.");
 try{return {success:true,...await startManagedFirestoreExport()};}
 catch(error){console.error("Manual Firestore backup failed",error);throw new HttpsError("failed-precondition","Backup could not start. Check the backup bucket setting and Cloud Functions service-account permissions.",{reason:error.message});}
});
