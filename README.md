# Enterprise ServiceDesk KPI Monitoring System

Deployable Next.js application for ServiceDesk KPI tracking with Supabase Authentication, role-based access control, KPI scorecards, rankings, schedules, ticket validation, and knowledge-check data model.

## Deploy to Supabase and Vercel

1. Create a Supabase project. In **SQL Editor**, run [`supabase/migrations/001_initial_schema.sql`](./supabase/migrations/001_initial_schema.sql).
2. In Supabase **Authentication > Users**, create the first administrator. Copy their UUID and run the final `insert` statement in the migration after replacing `USER_UUID`.
3. Create a local `.env.local` from `.env.example`, adding the project URL and anon key from Supabase **Settings > API**.
4. Run `npm install`, then `npm run dev` to test locally.
5. Push this repository to GitHub and import it into Vercel. Add the same two environment variables in Vercel **Project Settings > Environment Variables**, then deploy.

## Security model

- Standard users can view only their own KPI, schedule, and ticket records.
- Admin users can manage profiles, KPI scores, schedules, tickets, and exams.
- Password changes are handled by Supabase Auth; no passwords are stored in application tables.
- KPI grade calculation is generated in the database based on Service Desk Agent weights: Reliability 30%, Knowledge 10%, Ticket Compliance 20%, Communication QA 10%, MTTR 10%, First Response 20%.

## Extending role-specific scoring

The included database calculation covers Service Desk Agent KPIs. For Sr. Agent, Supervisor, and Head scorecards, add a `job_kpi_scores` table or database function using the weight rules supplied in the specification. This keeps each job title's score calculation auditable and prevents browser-side manipulation.
