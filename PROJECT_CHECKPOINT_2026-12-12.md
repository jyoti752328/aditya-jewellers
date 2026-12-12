# Aditya Jewellers — Pre-Reorganization Checkpoint
Date: 12 December 2026
Repository: https://github.com/jyoti752328/aditya-jewellers
Live site: https://jyoti752328.github.io/aditya-jewellers/
Checkpoint branch: pre-dashboard-reorganization-2026-12-12
Baseline commit: 21229796f5246fd0566187f83588412738cc8274

## Purpose and safety rule
This checkpoint records the current site structure and business rules before any dashboard reorganization. The goal is to simplify navigation and consolidate work into one Admin Control Centre, NOT to rebuild the app or remove working features.

Do not delete, overwrite, migrate, reset, or bulk-edit any customer, membership, payment, receipt, group, draw, coupon, settings, or ledger data during UI reorganization. Do not change authentication, Firestore rules, Cloud Functions, or scheme calculations unless separately requested and explicitly reviewed. Preserve current behavior. Inspect current main before every future edit; this branch is the rollback reference.

## Repository files observed on main at checkpoint
- index.html — customer registration and member login portal
- admin.html — main Admin Control Centre / groups, members, collections, draws, coupons and reports
- daybook.html — Daily Business Day Book
- member.html — member account dashboard
- offline-member-admin.html — offline customer profiles, memberships, offline payments, registration linking
- upi-member.html — member UPI payment request page
- upi-admin.html — admin UPI request approval page
- admin-preadd.html — legacy/pre-add admin page (do not remove without checking references)
- firestore.rules — Firestore security rules
- firebase.json — points to functions and firestore.rules
- functions/index.js and functions/package.json — backend callable functions
- manifest.json, service-worker.js, icons/ — installable web app/PWA assets
- README.txt — project setup and data model notes

## Existing pages and current user journeys
### Public / member side
- index.html: customer registration and mobile-number/password login.
- Source currently still asks for OTP verification during NEW customer registration; subsequent logins use mobile + password. Do not change the registration verification flow accidentally.
- member.html: member dashboard with pages for Lucky Draw Details, Paid & Pending Details, My Groups & Shares, Payment History & Receipts, Lucky Draw Results and Coupon Details.
- upi-member.html: member-specific UPI installment request workflow.
- Members should only see their own profile, group memberships, payment history and eligible draw/coupon information.

### Admin side
- admin.html: primary admin page with collection/payment entry, group/member management, draw/coupon workflows, and reports. Existing reports include Group-wise Collection, Pending/Overdue, Monthly Collection Register, Member-wise Pending Months, Monthly Tick Register and Pending Members — Who to Collect From. It includes Today's Collection Summary.
- daybook.html: separate admin-only Day Book with:
  - Cash in Hand — Opening Cash, Cash Received, Cash Paid, Current Cash in Hand.
  - Cash balance counts transactions explicitly marked Cash; UPI/Bank excluded; test entries excluded.
  - New Entry: Member Installment, Person/Party transaction, Business Expense.
  - Member lookup by exact name + permanent lucky number; supports registered and offline members.
  - Create offline member and membership during first collection entry.
  - Pending installment month selection and multi-month allocation.
  - Payment saved to existing member ledger and dayBookEntries with receipt.
  - Person/Party ledger and transactions: money lent/repaid, other receipts/payments, jewellery sale/purchase, advances.
  - Daily expenses with payment mode.
  - Day Book History, Person-wise Ledger, Member Register.
  - Monthly Collection Register and Customer-wise Pending Report.
  - Recent Day Book Entries.
  - Receipt print/PDF and WhatsApp message sharing for new receipts.
  - Historical Group Installment rows now have View / Print Receipt PDF and Share on WhatsApp actions in history and person ledger.
  - Quick Menu at top scrolls to Cash in Hand, New Collection/Entry, History, Member Register, Monthly Report and Recent Entries.
- offline-member-admin.html: create offline profile, add additional group membership, record offline payment, edit/assign group, view pending registrations, link offline profile to registered customer while preserving offline archive, search offline members.
- upi-admin.html: admin review/approval/rejection of UPI payment requests.
- admin-preadd.html: legacy/pre-add utility; retain until code references and use are checked.

## Business and scheme rules to preserve
- Business: Aditya Jewellers, Delhi.
- Gold Kitty scheme details set by user: ₹3,000 per share per month; 20-month schedule; group capacity commonly 100 members/shares as configured; monthly lucky draw; one draw winner per month; winner stops future installments and receives ₹60,000 worth of gold. Four monthly coupons of ₹500 each were also specified.
- Important: do not assume every Group shares the same start month or collection dates. Group-wise scheme dates and collection windows are configured separately.
- D1 collection window: 5th–10th; pending/overdue according to the Group's configured window.
- A2 and other configured Groups: commonly 20th–25th; pending from the 20th, overdue after the 25th. No penalty/late fee.
- Check each Group's saved schemeStartMonth, collection start/end dates, draw day and first draw date before changing any schedule.
- Group membership is admin-assigned. Members cannot change their own group assignment.
- A member may have multiple Group memberships; don't assume one member = one Group.
- Members see only their own records.
- Test payments (isTest true) must be excluded from genuine collection and genuine pending totals.
- Preserve payment monthAllocations and receipt IDs; never count test records as real customer installments.
- Keep Azad Ansari's existing profile/membership exactly as currently saved; do not delete or auto-assign. Verify current database state before any future edit.
- Share counts determine monthly due (normally shares × ₹3,000). Existing member share counts such as Sonu JP and Vassu (2 shares each) and Himanshi (1 share) were previously confirmed by user; do not overwrite.

## Cash in Hand calculation
- Stored opening cash document: schemeSettings/dayBookCash.
- Formula: Opening Cash + Cash Received - Cash Paid.
- Only entries with paymentMode === "Cash" are included; UPI and Bank are excluded.
- Test payments are excluded.
- Old historical entries without a paymentMode are not automatically classed as cash. Do not infer or backfill their mode.

## Authentication / security notes observed
- Firebase project: aditya-jewellers-3efd1.
- Firebase Authentication + Cloud Firestore.
- Admin UID check in site code and Firestore rules: XfGHOAvHmgaJiMgZcf989LoMQE22.
- Member login is mobile-number/password (email alias convention documented in README.txt). New registration currently verifies mobile by OTP, then sets password.
- Admin-assisted password reset exists in backend workflow; do not change login/reset flow without approval.
- firestore.rules has Admin-only writes for group/member administration, payments, dayBookEntries, otherAccounts, dailyExpenses, offlineMembers and offlinePayments; member reads are scoped to own user/memberships/payments/group draw/coupon data as defined in rules.
- firebase.json references functions and firestore.rules.
- No Storage rules file is listed in repository root; Storage security was not verified in this checkpoint.
- No live Firebase end-to-end test was performed during this review. Source review is not proof of deployed runtime behavior.

## Recent code changes on main at checkpoint
- 197e4c6: Cash in Hand running balance added to daybook.html.
- 78fc07b and de2bd4c: receipt-only print/PDF popup and WhatsApp receipt message support.
- a94ad8d: historical receipt actions added to history and person ledger.
- 2122979: Day Book Quick Menu navigation added.
- daybook.html JavaScript syntax was checked after these updates.
- No customer data was changed by these code changes.

## Agreed reorganization plan
1. First audit and document all current pages, actions, data collections, fields, calculations and rules.
2. Prepare a single Admin Control Centre with simple large sections/shortcuts.
3. Consolidate navigation and avoid duplicate entry screens. A payment should be entered once and update the correct existing member ledger, Day Book, receipt and reports according to current data flow.
4. Keep all existing workflows available until each replacement is checked against the old one.
5. Work in small steps. After each step, run syntax checks and compare feature checklist. Test with a designated test account; do not use real payment/customer data as test data.
6. Do not remove old pages until their functions have a verified replacement and the user explicitly approves removal.
7. Before any schema/data/rules/auth change, explain impact and get explicit approval.
8. The user prefers one clear step at a time and does not want repeated screenshots or already completed steps.

## Open verification items (do not claim complete)
- Live test on mobile of Day Book quick menu, historical receipt PDF, and WhatsApp share after deployment/cache refresh.
- Confirm current Group settings and actual live balances from Firebase before relying on any report totals.
- Verify full functions/index.js behavior and deployment status before any backend change.
- Verify PWA install and service worker behavior if the main navigation is changed.
- Verify the exact references/links to admin-preadd.html before considering it redundant.
- Confirm scheme terms and group-specific dates with user before publishing any changed terms.
