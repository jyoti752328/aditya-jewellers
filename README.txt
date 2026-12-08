ADITYA JEWELLERS — MULTI-GROUP / MULTI-SHARE WEBSITE PACKAGE
============================================================

Included files
--------------
index.html       Registration and mobile/password login
admin.html       Admin: create Groups, assign multiple Group memberships and Shares,
                 enter payments, publish draws/coupons, migrate legacy assignments
member.html      Premium Maroon & Gold member dashboard; one login, many Groups
upi-member.html  Group-specific UPI installment request
upi-admin.html   Admin approval/rejection of UPI requests
firestore.rules Firestore security rules for the new data model

IMPORTANT BEFORE GOING LIVE
---------------------------
This package is prepared for the existing Firebase project:
  Project: aditya-jewellers-3efd1
  Admin UID: XfGHOAvHmgaJiMgZcf989LoMQE22
  UPI ID currently used: 9999773096@ptyes

Do not collect real customer payments until the rules, migration and payment flow
have been tested with a separate test member and test Group. This code is not a
legal or regulatory approval of any jewellery savings / kitty scheme.

GITHUB INSTALLATION (ONE-TIME FILE REPLACEMENT)
-----------------------------------------------
1. Open https://github.com/jyoti752328/aditya-jewellers
2. For each of the five HTML files listed above, open the existing file, choose
   Edit (pencil) or Add file > Upload files, replace it with the matching file
   from this package, and Commit changes to main.
3. Add firestore.rules to the repository as a reference copy. GitHub Pages does
   NOT publish Firestore Rules automatically.
4. Open Firebase Console > Firestore Database > Rules. Copy the full contents
   of firestore.rules from this package into the Rules editor and Publish.
5. Wait for GitHub Pages deployment, then test login and dashboards.

LEGACY DATA MIGRATION
---------------------
The old app stored one Group directly on users/{uid} using groupId and
luckyNumber. The new app stores memberships under:
  users/{uid}/memberships/{groupId}

After publishing the new Firestore Rules and replacing the HTML files:
1. Sign in as Admin.
2. Open Admin Dashboard > Legacy Data Migration.
3. Click "Migrate Legacy Group Assignments" ONCE and confirm.
4. It creates one-share membership documents only for old members with an old
   groupId + luckyNumber, and skips a membership that already exists.
5. Old user documents and old payment documents are NOT deleted or overwritten.

Old payment records without groupId remain visible as:
  Legacy payment — Group not recorded
Do not manually assign historical payments to a Group unless you have verified
which Group they belong to in your own records.

NEW ADMIN WORKFLOW
------------------
1. Create Group (capacity field is the share capacity limit configured for the
   Group; keep within the practical limit you want to administer).
2. Enter a registered member's mobile number.
3. Select a Group, enter Shares, and enter exactly that many unique Lucky Numbers
   separated by commas. Example: 5 shares => 101,102,103,104,105.
4. To add the same member to another Group, repeat with the same mobile and a
   different Group. Do not create a second login for that member.
5. Monthly installment is calculated as Shares x ₹3,000.
6. For Admin-entered payments, select the correct Group. Amount defaults to
   Shares x ₹3,000; Admin can enter another amount if needed.
7. For UPI, the member chooses a Group; the page calculates the installment.
   Admin must verify actual bank credit before approving a request.

DATA MODEL
----------
users/{uid}                          One login/profile per mobile
users/{uid}/memberships/{groupId}    One Group membership per member per Group
  groupId, groupName, shares, luckyNumbers[], status
payments/{paymentId}                 Group-specific payment history
paymentRequests/{requestId}          Pending UPI requests
 drawwinners/{group_month}           Group draw result
coupons/{group_month_couponNo}       Four coupon results per Group/month

LIMITATIONS / CHECKS REQUIRED
-----------------------------
- The existing authentication method is retained: mobile number maps to the
  Firebase email alias <mobile>@adityajewellers.in. Password reset remains an
  Admin-assisted process unless separately implemented.
- A member may have many Groups, but this package uses one membership document
  per Group per member. Re-saving a Group membership updates that Group's share
  count and lucky-number list; do not change it after draws/payments without
  reconciling your business records.
- Group lucky-number uniqueness is checked by the Admin page when assigning.
  Admin must avoid simultaneous assignments that race each other.
- Firestore Rules enforce Admin-only writes for memberships, payments, draws,
  coupons and groups. Rules should be tested in Firebase Rules Playground.
- The Firebase web API key is a client identifier, not an authorization secret.
  Access control depends on Firestore Rules and Firebase Authentication.
- Before real payments, independently verify UPI payee name, bank settlement,
  refunds, customer disclosures, scheme terms, and applicable legal compliance.


LATEST PACKAGE UPDATE
---------------------
- Registration includes Show/Hide password controls and Confirm Password validation.
- After successful registration, the member remains signed in; an OK popup leads
  directly to member.html. Admin assigns the first Group and Shares later.
- Admin assigns a permanent Member ID on the first successful Group assignment:
  AJ-0001, AJ-0002, and so on. Existing Member IDs are preserved.
- Member ID appears in the Admin member list, member dashboard, payment receipts,
  and published draw/coupon results.
- The Member ID counter is stored in counters/memberId and is Admin-only under
  the included Firestore Rules.

INSTALLATION REMINDER
---------------------
Replace the matching files in GitHub with the files in this ZIP. Publish the
included Firestore Rules in Firebase Console (GitHub Pages does not publish
Firestore Rules). These files have been syntax-checked, but live Firebase
authentication, rules, payment and draw flows still require testing.


NEW MEMBER ACCOUNT FEATURES (Dec 2026): Admin can save scheme start month, collection window (default 20-25), monthly draw day (default 25), and first draw start date. Member account displays calendar and per-month paid/pending amounts. Admin payment entry now includes Installment Month; old records fall back to payment date month. Update Firestore Rules from this package to allow schemeSettings.


GROUP-WISE SCHEDULE UPDATE (Dec 2026): Scheme start month, collection dates, monthly draw day and first draw date are now saved separately on each Group document. Admin selects a Group in Group-wise Scheme Dates & Collection Settings. Member dashboard loads each assigned Group schedule separately and calculates that Group's paid/pending installments using that Group's start month. Configure a schedule for every Group; groups without a schedule display a notice rather than inheriting another Group's dates. Firestore Rules already allow Admin to update Group documents and assigned members to read their own Group documents.
