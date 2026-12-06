# Scientific Conference Management System

A full-stack application for a single conference review round. Authors submit anonymous PDFs, reviewers annotate passages and recommend an outcome, and the chair publishes the final decision. The author can then read the decision and the chair's official feedback.

[Live application](https://scientific-conference-management.vercel.app/login) · [Local setup](#part-1-running-the-project-locally) · [Deployment](#part-2-deploying-to-vercel) · [User guide](#user-guide-and-end-to-end-test) · [Video demo](#video-demo)

## Team information

| Name | Student number | Email |
| --- | --- | --- |
| Hengjing Zhang | 1008912385 | hengjing.zhang@mail.utoronto.ca |
| Wenxi Chen | 1003795761 | wxi.chen@mail.utoronto.ca |

## Motivation and objectives

A reviewer needs the manuscript and a place to record feedback. The chair also needs the author's identity, each reviewer's recommendation and a record of which reviews are complete. Sharing all of this in one folder or email thread makes it easy to send a private comment to the wrong person.

We built the system around three rules. Each role sees only the records it needs. Each review refers to the exact PDF the reviewer read. The chair can publish a decision only after every assigned reviewer has submitted. We kept the scope to one round with two possible outcomes, Accept and Reject.

## Architecture and features

| Component | Role in this project |
| --- | --- |
| Next.js App Router and TypeScript | A single application serves the frontend and backend. Server Components load dashboard data. Server Actions save author drafts. Route Handlers handle PDF access, assignments, reviews and decisions. |
| React, Tailwind CSS and shadcn/ui | Responsive dashboards show actions for each role. Client components handle the searchable reviewer picker, review forms and interactive PDF reader. |
| Better Auth | Email and password sign-in establishes a session. The server checks the user's role and their relationship to the paper before returning a manuscript or accepting a change. |
| PostgreSQL and Drizzle ORM | Store accounts, submissions, file metadata, assignments, annotations, reviews and decisions. A unique constraint prevents assigning the same reviewer twice to the same PDF. |
| Private Amazon S3 | Stores the manuscript bytes. PostgreSQL holds the object key. The browser requests a PDF through the application, which checks access before reading the object from S3. |
| `pdf-parse` and React-PDF (PDF.js) | The server checks the PDF structure, page count, metadata and selectable text. The reader stores highlights as page-relative rectangles so they can be drawn again after zooming or reopening the file. |

Our two advanced features are **role-based authorization** and **PDF processing and annotation**. Reviewers see their own assignments and notes. The chair sees individual reports and chooses which feedback to release. The validator accepts PDFs up to 15 MiB and 50 pages, with at least 20 characters of extracted page text. It flags common identity-related metadata. Authors still need to check the manuscript itself for names and affiliations.

## Part 1: Running the Project Locally

### 1. Install the application

Our local setup uses Node.js 24.x with npm, PostgreSQL 18.x with `psql`, and Git. The AWS browser sign-in command below requires AWS CLI v2.32.0 or later. Use a private S3 bucket and an AWS identity with read, write and delete access to objects under `papers/`. [AWS CLI sign-in guide](https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-sign-in.html)

```sh
git clone https://github.com/Charlie2hang/scientific-conference-management.git
cd scientific-conference-management
npm ci
```

Run the remaining shell commands from this directory. In Windows PowerShell, use `npm.cmd` and `npx.cmd` if script execution is restricted.

### 2. Create a local database

Start PostgreSQL. For a fresh setup, open an administrator session.

```sh
psql -U postgres -h 127.0.0.1 -p 5432 -d postgres -W
```

Run these commands inside `psql`. The password prompt sets the password for the application database user. If you already have a database and role for this project, reuse them.

```text
CREATE ROLE conference_app WITH LOGIN;
\password conference_app
CREATE DATABASE conference_management OWNER conference_app ENCODING 'UTF8';
\q
```

### 3. Configure the environment and S3

Credentials sent to TA

On a fresh clone, copy [the environment template](.env.example) to `.env` in the project root. Use `Copy-Item .env.example .env` in PowerShell or `cp .env.example .env` on macOS or Linux. Fill in the following values locally.

| Variable | Local value |
| --- | --- |
| `DATABASE_URL` | `postgresql://conference_app:YOUR_PASSWORD@127.0.0.1:5432/conference_management`. URL-encode special characters in the password. |
| `BETTER_AUTH_URL` | `http://localhost:3000` |
| `BETTER_AUTH_SECRET` | Generate a local secret with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. |
| `AWS_PROFILE` | Name of your authorized AWS CLI profile, for example `scm-dev`. |
| `AWS_REGION` | Region of your bucket, for example `ca-central-1`. |
| `AWS_S3_BUCKET` | Name of the private bucket accessible to that profile. |

The local database password and Better Auth secret are created on the computer running the app. To test PDF uploads, use a private bucket you control or a test identity that the team has authorized for its bucket. Set the bucket name and region in `.env`. The profile name alone does not grant access.

For the example profile and region, sign in and confirm which identity the CLI is using. Substitute your own profile and region if they differ.

```sh
aws login --profile scm-dev --region ca-central-1
aws sts get-caller-identity --profile scm-dev
```

### 4. Apply migrations, check connections and start the server

```sh
npx drizzle-kit migrate
npx tsx scripts/check-db.ts
npx tsx scripts/check-s3.ts
npm run dev
```

The database check prints the connected database and user. The S3 check writes a temporary object, reads it back and deletes it. Open [the local application](http://localhost:3000). The same server handles the UI and API. For a local production build, stop the development server, run `npm run build`, then `npm start`.

### 5. Set up the test accounts

On a fresh local database, register **four separate accounts** at [the registration page](http://localhost:3000/register): one author, one chair and two reviewers. Each account starts as an author. Keep the two future reviewer accounts free of submissions so the chair can grant them reviewer access.

To create the first chair, sign out of that account and connect to the **local project database**.

```sh
psql -U conference_app -h 127.0.0.1 -p 5432 -d conference_management -W
```

Replace the example email with the one you registered for the chair. The update should print `UPDATE 1`.

```sql
UPDATE "user"
SET role = 'CHAIR'
WHERE email = 'chair1@example.com' AND role = 'AUTHOR';
```

Exit with `\q`. Sign in as the chair, open **Manage Reviewers**, search for each of the two reviewer accounts and select **Grant Reviewer**. Sign in again after a role change. For the walkthrough below, use separate browser profiles or sign out between roles.

## Part 2: Deploying to Vercel

We deployed the Next.js application from a source ZIP using Vercel Drop. Neon hosts the production PostgreSQL database. A private Amazon S3 bucket holds the manuscript PDFs. To try the deployed app, open the login page and register an author account. [Open the live application](https://scientific-conference-management.vercel.app/login)

### 1. Prepare the production source

The deployed ZIP includes two changes specific to Vercel. When preparing a fresh ZIP from this repository, apply both in the production copy before uploading it.

- **S3 access.** In `src/lib/s3.ts`, read the bucket name from `S3_BUCKET_NAME`. Configure the AWS SDK client to use Vercel's `awsCredentialsProvider` with `AWS_ROLE_ARN`. This gives the running application temporary credentials for its S3 bucket. For a fresh build, include `@vercel/oidc-aws-credentials-provider` in the production dependencies. [Vercel's AWS integration reference](https://vercel.com/docs/oidc/reference)
- **PDF validation.** In `next.config.ts`, use `outputFileTracingIncludes` for the submission PDF route. Include the server-side PDF parser worker and the native `@napi-rs/canvas` files. Our first deployment built successfully but failed when an author checked a PDF because the native dependency was missing. [Team deployment notes](docs/deployment.md)

Upload the production source ZIP through Vercel Drop. Use the directory containing `package.json`, `package-lock.json` and `drizzle/` as the project root. Keep the local `.env` file out of the ZIP.

### 2. Connect the services and set production variables

Connect Neon and the AWS S3 integration to the Vercel project's **Production** environment. Before the production build, check these values in the project's environment settings.

| Variable | Production value |
| --- | --- |
| `DATABASE_URL` | Connection string supplied by Neon. |
| `BETTER_AUTH_URL` | The site's origin. For our deployment, use `https://scientific-conference-management.vercel.app`. |
| `BETTER_AUTH_SECRET` | A random secret generated for this deployment. Store it as a sensitive variable. |
| `AWS_REGION` | Region of the production S3 bucket. |
| `AWS_ROLE_ARN` | Role that Vercel can assume to access the bucket. |
| `S3_BUCKET_NAME` | Name of the private bucket supplied by the S3 integration. |

### 3. Initialize the database and build

For the first deployment against a new Neon database, use the following Vercel **Build Command**.

```sh
npm exec -- drizzle-kit migrate && npm run build
```

Deploy and check the build log for a successful migration. Once Vercel reports **Ready**, restore the regular build command, `npm run build`. For later releases that change the schema, apply the new migrations before deploying code that uses them.

### 4. Verify the deployed app

| Action | Expected result |
| --- | --- |
| Register, sign in as an author, save a draft and refresh the dashboard. | The draft is still there. This checks authentication and persistence in Neon. |
| Open **Edit Draft**, select the [two-page text PDF](docs/test%20paper/selectable-text-2-pages.pdf) and click **Check PDF**. | The validator reports two pages and finds selectable text. This exercises the PDF worker in the deployed function. |
| Confirm anonymity, choose **Upload PDF to S3**, then open the saved preview. | The same PDF opens. This checks both writing to and reading from private S3 with the production role. |

## User guide and end-to-end test

Follow one paper through the system. On the dashboards, its status progresses from `DRAFT` to `SUBMITTED`, then `UNDER_REVIEW` and `REVIEWS_COMPLETED`. The chair's decision sets the final status to `ACCEPTED` or `REJECTED`.

1. **Author — create a draft.** Enter a title, abstract and comma-separated keywords. Select **Save Draft**. Open **Edit Draft** from the dashboard. At this point the author can still edit or delete the draft.

2. **Author — check and submit the PDF.** Choose a text-based sample below and select **Check PDF**. Read the metadata warnings, confirm anonymity and select **Upload PDF to S3**. Open the preview to check the saved file. Confirm and select **Submit Paper**. Draft editing now closes. Each draft accepts one PDF, so use a new draft to test a second upload.

3. **Chair — assign reviewers.** On the Chair Dashboard, find the submitted paper. Search by name or email, select two different reviewers and confirm. Use **Add Reviewer** for a larger panel, up to 20. Each selected reviewer should now see the assignment.

4. **Reviewer — annotate and review.** Open the assignment. Select a passage, add a comment and choose **Save Highlight**. Reopen the PDF or change the zoom to check that the highlight stays on the passage. Score originality, technical quality and clarity from 1 to 5. Enter overall comments, feedback to the author and a recommendation. Select **Save Draft Review**, then **Submit Final Review**. The submitted review and its annotations become read-only. Repeat with the second reviewer and check that the paper reaches `REVIEWS_COMPLETED` only after both reviews are in.

5. **Chair — publish the decision.** Open **View Reviews** and compare the reports. Choose Accept or Reject and write the official feedback. Use **Add to official feedback** to include a reviewer's comments. Confirm the decision.

6. **Author — read the result.** On the Author Dashboard, open **View Decision**. Check that the outcome and official feedback match what the chair published. Reviewer identities and the chair's private notes stay confidential.

### Test PDFs

These files are in [docs/test paper](docs/test%20paper/). We ran the project's local validator on all seven. Use any of the four sample papers for the full workflow.

| File | Expected result |
| --- | --- |
| [Edge inference](docs/test%20paper/anonymous_paper_1_edge_inference.pdf), [rank fusion](docs/test%20paper/anonymous_paper_2_rank_fusion.pdf), [bike rebalancing](docs/test%20paper/anonymous_paper_3_bike_rebalancing.pdf), [temperature gaps](docs/test%20paper/anonymous_paper_4_temperature_gaps.pdf) | All four pass. Use them to try a full submission, review and decision. |
| [Two pages of selectable text](docs/test%20paper/selectable-text-2-pages.pdf) | Passes with two pages. Use it to test text selection, highlighting and zoom. |
| [Two image-only pages](docs/test%20paper/image-only-2-pages.pdf) | Rejected because the pages contain too little selectable text for highlighting. |
| [Truncated PDF](docs/test%20paper/truncated.pdf) | Rejected because the PDF structure cannot be parsed. |

To repeat a check without starting the server or uploading anything to S3, run the following command with the desired file path. The checker prints `valid: true` for an accepted file and returns exit code 1 for a rejected file.

```sh
npx tsx scripts/check-pdf.ts "docs/test paper/selectable-text-2-pages.pdf"
```

## Video Demo

The team demonstrates the application on screen and explains the review workflow and its technical highlights.

 [Watch the narrated demo on YouTube](https://youtu.be/voKj1YxaCCE?si=BIZ5nT7LObHv6sZ3)

## AI assistance and verification

We used ChatGPT to explore reviewer assignments and Codex to investigate annotation locking and PDF validation. One early AI-assisted change let the chair assign more than two reviewers, but the decision screen still assumed exactly two. We corrected that check and tested a paper with three reviewers. Each submitted a review, the chair rejected the paper, and the author saw the official decision. The interaction record also describes how we checked overlapping annotation edits and review submission, and how we tested PDFs with no selectable text. [AI interaction record](docs/ai-session.md)

## Individual Contributions

- **Hengjing Zhang**

  Led development of the application, from the author's first draft to the chair's final decision.

  **Database and access control**

  - Designed the PostgreSQL schema and wrote the Drizzle migrations that link each manuscript to its assignments, reviews and decision.
  - Integrated Better Auth and added server-side access checks so authors can open their own papers and reviewers can open their assigned manuscripts.

  **Paper submission and review**

  - Built the author draft and submission workflow, including PDF validation, private S3 uploads and manuscript previews.
  - Implemented reviewer highlights and comments. Fixed a timing issue so submitting a final review also locks its annotations.

  **Reviewer assignment and chair decisions**

  - Extended reviewer assignment from two fixed slots to a searchable panel of 2–20 reviewers.
  - Updated the decision workflow to wait for every assigned review and let the chair choose which feedback reaches the author.

- **Wenxi Chen**

  Led the Vercel deployment and verified that authors could submit and reopen manuscripts on the live site.

  **Production infrastructure**

  - Connected the deployed application to Neon PostgreSQL and configured the first build to apply the database migrations.
  - Configured the production S3 client to use temporary AWS credentials for access to the private manuscript bucket.

  **PDF processing in production**

  - Fixed a PDF validation failure in the deployed function by including the parser worker and its native canvas dependency in the build.
  - Tested the fix with a text-based manuscript. Checked that validation passed, the upload completed and the saved preview opened from S3.

  **Deployment documentation**

  - Documented the production variables, first-build command and verification steps in the [deployment guide](docs/deployment.md).

## Lessons learned

Testing a third reviewer exposed a rule that our two-reviewer tests had missed. We learned to check each workflow change from all three roles, through to the decision the author actually sees.

The first Vercel build omitted a native dependency used by the PDF parser. We learned to verify the deployed system by uploading a manuscript and reopening its preview. That single workflow checks parsing, database persistence and private file access together.
