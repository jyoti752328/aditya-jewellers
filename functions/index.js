const {onCall,HttpsError}=require("firebase-functions/v2/https");
const {initializeApp}=require("firebase-admin/app");
const {getAuth}=require("firebase-admin/auth");
const {getFirestore,FieldValue}=require("firebase-admin/firestore");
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
\nexports.adminDeleteMemberAccount=onCall({region:"asia-south1",maxInstances:5},async(request)=>{\n if(!request.auth||request.auth.uid!==ADMIN_UID)throw new HttpsError("permission-denied","Only the authorized Admin can delete member accounts.");\n const uid=request.data&&request.data.uid;\n if(typeof uid!=="string"||!uid||uid===ADMIN_UID)throw new HttpsError("invalid-argument","Invalid member account.");\n const userRef=db.collection("users").doc(uid),userSnap=await userRef.get();\n if(!userSnap.exists)throw new HttpsError("not-found","Member profile not found.");\n const member=userSnap.data();\n if(member.role!=="member")throw new HttpsError("permission-denied","Only member accounts can be deleted.");\n if(String(member.name||"").trim().toLowerCase()==="azad ansari")throw new HttpsError("failed-precondition","Azad Ansari's profile is protected and cannot be deleted.");\n const payments=await db.collection("payments").where("memberUid","==",uid).get();\n const genuine=payments.docs.filter(d=>d.data().isTest!==true);\n if(genuine.length)throw new HttpsError("failed-precondition","This member has genuine payment records. Deletion is blocked to protect financial history; contact Admin support for account deactivation instead.");\n const requests=await db.collection("paymentRequests").where("memberUid","==",uid).get();\n const invites=await db.collection("memberInvites").where("redeemedBy","==",uid).get();\n const batch=db.batch();\n payments.docs.forEach(d=>batch.delete(d.ref));\n requests.docs.forEach(d=>batch.delete(d.ref));\n invites.docs.forEach(d=>batch.update(d.ref,{status:"cancelled",redeemedBy:FieldValue.delete(),redeemedAt:FieldValue.delete(),cancelledAt:FieldValue.serverTimestamp()}));\n await batch.commit();\n await db.recursiveDelete(userRef);\n try{await getAuth().deleteUser(uid);}catch(e){if(e.code!=="auth/user-not-found")throw e;}\n return {success:true,deletedUid:uid,removedTestPayments:payments.size,removedPaymentRequests:requests.size};\n});\n