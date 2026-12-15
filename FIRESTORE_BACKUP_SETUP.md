# Aditya Jewellers — Firestore backup setup

## What the repository now contains

- `scheduledFirestoreBackup`: starts a managed export of **all Firestore collection groups** every day at 02:00 Asia/Kolkata.
- `adminRunFirestoreBackup`: callable function restricted to the existing Admin UID; it starts an export on demand.
- Exports are written under `gs://BUCKET_NAME/firestore-backups/YYYYMMDDTHHMMSSZ`.

These functions are **not active until the Cloud Storage bucket, IAM permissions, and Functions deployment steps below are completed**. A GitHub commit alone does not deploy Cloud Functions or create a backup.

## One-time Google Cloud setup

1. Confirm the Firebase project is on the Blaze plan and billing is active. Firestore managed export requires billing.
2. In Google Cloud Console, create a **private Cloud Storage bucket** in the same location as the Firestore database. Do not use a Requester Pays bucket. Choose a globally unique bucket name and keep it private.
3. In the Google Cloud Console, open Cloud Functions / Cloud Run and inspect the runtime service account used by the second-generation functions. The usual default is `PROJECT_NUMBER-compute@developer.gserviceaccount.com`; use the actual service account shown for the deployed function if it is customized.
4. Grant that runtime service account:
   - Project role: **Cloud Datastore Import Export Admin** (`roles/datastore.importExportAdmin`).
   - Bucket role: **Storage Admin** (`roles/storage.admin`) on the backup bucket.
5. If the Firestore database uses the Firestore service agent for import/export, Google documents that the service agent in the same project can access the bucket by default. For a bucket in a different project, grant the Firestore service agent the documented bucket access as well.

## Deploy the backup functions

From the repository root in a terminal where Firebase CLI is authenticated to the correct project:

```bash
cd functions
npm install
cd ..
firebase use
firebase deploy --only functions:scheduledFirestoreBackup,functions:adminRunFirestoreBackup
```

During deployment, when prompted for `FIRESTORE_BACKUP_BUCKET`, enter the **bucket name only** (not a `gs://` URL and not a folder path). Confirm the selected Firebase project is the production Aditya Jewellers project before deploying.

The scheduled function creates a Cloud Scheduler job as part of deployment. Confirm it appears with schedule `0 2 * * *` and timezone `Asia/Kolkata`.

## Verify a backup

- In Cloud Functions / Cloud Run logs, check for `Scheduled Firestore backup accepted` or `Firestore backup export started` and note the operation name.
- In Cloud Storage, confirm a new `firestore-backups/` export folder appears and contains Firestore export metadata/data files.
- A function log saying the export operation started is **not by itself proof that the export completed**. Check the operation status and the files in the bucket.

## Restore / recovery

Firestore managed exports are restored with the Firestore import operation. Before restoring production data, identify the exact backup folder and preferably test the import into a separate test project first.

Example Cloud Shell command (replace the bucket and exact backup folder):

```bash
gcloud config set project YOUR_FIREBASE_PROJECT_ID
gcloud firestore import gs://YOUR_BACKUP_BUCKET/firestore-backups/EXACT_BACKUP_FOLDER
```

**Important:** importing can overwrite documents with matching IDs in the target database. It is not a one-click rollback and it does not automatically delete newer documents that are absent from the export. Do not run an import against production until the target, backup timestamp, and recovery plan have been checked.

## Retention and cost

- Firestore managed export incurs one read operation per document exported. Cloud Storage also has storage charges. Review billing and usage.
- Configure a Cloud Storage lifecycle rule for the `firestore-backups/` prefix if you want automatic retention (for example, 30 days). Do not set lifecycle deletion until you have confirmed a successful backup and a separate retention policy.
- Keep the bucket private; do not publish backup files or put credentials/service-account keys in GitHub.

## Current status

The backup function code is committed, but the live scheduled backup is **pending the one-time bucket/IAM setup and Firebase Functions deployment**. No Firestore data has been changed by adding this code.
