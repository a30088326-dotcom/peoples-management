# Peoples Management

HR application source for the React frontend and the TypeScript API.

- `frontend/` contains the HR interface, frontend tests, and the Amplify build configuration.
- `backend/` contains the API, database definitions, and AWS infrastructure.
- `backend/database/` contains schema and table definitions.

The live site is [Peoples Management](https://main.d1hm9lr657368h.amplifyapp.com). Amplify builds its production frontend from the `main` branch of [the frontend repository](https://github.com/a30088326-dotcom/frontend).

For a local preview of the frontend, install its dependencies and run `npm run dev:cloud` in `frontend/`. Open [localhost:5174](http://localhost:5174). This preview uses the existing authenticated AWS API.

## Run a clean local demo on Windows

This repository includes the database structure, not employee data or shared login credentials.

1. Install Node.js (compatible with the project's Vite version) and MySQL 8.4. In MySQL Workbench, create and select an empty local schema called **peoples_hr_demo**, then run **backend/database/schema.sql** in that schema.
2. Run **npm ci** in both **backend** and **frontend**.
3. Copy **backend/.env.example** to **backend/.env**. Set **DATABASE_URL** to the local demo schema using a MySQL account with permissions on that schema. Set **JWT_SECRET** to your own long random secret. Do not commit **.env**.
4. In **backend**, run **node local-tools/create-demo-admin.cjs**. This creates a demo-only Super Admin and prints a random password once. It refuses a nonlocal database, a different schema, or a database with existing users.
5. Double-click **Start App.bat**, then sign in and select **Offboarding**. The frontend runs at **http://127.0.0.1:5175** and the local API at **http://127.0.0.1:3002**. The demo initially has no employees or offboarding requests. Create only fictional records to try workflows.

For an existing local restore, set **DATABASE_URL** to your restored MySQL database and use **Start App.bat** with your existing account. Do not run the demo-account script in a restored database. **npm run dev:cloud** connects to the hosted API, not the local demo.
