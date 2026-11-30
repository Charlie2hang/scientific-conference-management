# Production deployment

Deployment setup and production smoke testing by Wenxi Chen.

The Next.js application runs on Vercel. Neon PostgreSQL stores accounts, submissions, review assignments, decisions, and annotations. A private Amazon S3 bucket stores manuscript PDFs. The application checks access before loading a file.

## Vercel project setup

The course demo was deployed from a source ZIP using Vercel Drop. Set up a Next.js project, connect the Neon and AWS S3 Marketplace resources to its Production environment, and set the Better Auth variables before the production build.

| Variable | Source |
| --- | --- |
| `DATABASE_URL` | Neon integration |
| `BETTER_AUTH_URL` | Production app origin, including `https://` |
| `BETTER_AUTH_SECRET` | Random secret stored as a sensitive Vercel variable |
| `AWS_REGION` | AWS S3 integration |
| `AWS_ROLE_ARN` | AWS S3 integration |
| `S3_BUCKET_NAME` | AWS S3 integration |

Keep credentials and connection strings in the deployment environment. The local-development workflow can continue to use its AWS profile and `AWS_S3_BUCKET` configuration.

## Deployment source adjustments

The uploaded production copy included two changes needed for this hosting setup. Apply these when rebuilding from an earlier source export.

1. Configure the server-side AWS SDK client to use `awsCredentialsProvider` from `@vercel/functions/oidc` with `AWS_ROLE_ARN` when that variable is set. Accept the Marketplace bucket name from `S3_BUCKET_NAME` while retaining the local bucket configuration. The integration provides short-lived AWS credentials.
2. Include the PDF parser's worker and native `@napi-rs/canvas` files in Next.js output file tracing for the submission PDF route. The first deployed PDF validation run failed because the native module was missing from the function bundle. Including the native dependency and worker resolved the runtime error.

## Initialize PostgreSQL and deploy

For the initial production deployment, run the repository's Drizzle migrations before serving traffic. The deployment used the following temporary Vercel Build Command.

```sh
npm exec -- drizzle-kit migrate && npm run build
```

Check the build logs for successful migration and a ready deployment. Restore the standard build command once database initialization has completed. Apply subsequent schema changes explicitly before deploying code that depends on them.

## Production smoke test

The deployed app was verified with a test Author account and a small, synthetic, text-based PDF.

1. Register, sign in, and save a draft submission. This checks the deployed app's connection to PostgreSQL.
2. Select a PDF, run validation, confirm anonymization, and upload the file.
3. Open the saved PDF preview. A successful preview verifies that the app can retrieve the file from private S3.
4. Confirm the production URL and the Vercel deployment status before starting the class demo.

For the audience signup demo, execute this read-only query in the production database's Query tab. It shows demo names, creation times, and roles without displaying email addresses.

```sql
SELECT name AS demo_nickname, created_at AS registered_at, role
FROM public."user"
WHERE name ILIKE '%demo%'
ORDER BY created_at DESC;
```
