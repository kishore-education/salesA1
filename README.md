# Flame — Gas agency order planning

Flame is a React dashboard for customer contacts, cylinder orders, and repeat-demand estimates. The Cloudflare deployment serves the Vite frontend from Pages Functions and runs its API on Cloudflare Workers with D1. The original FastAPI backend remains available for local development and the Windows desktop build.

## Deploy to Cloudflare

You need a Cloudflare account and Node.js/npm. **This app has no user login. Protect the Pages site with Cloudflare Access before publishing it**, because it contains customer names and phone numbers. Apply Access protection to production and preview hostnames so a preview URL cannot bypass the policy.

1. Install dependencies and authenticate:

   ```sh
   npm install
   npx wrangler login
   ```

2. Create the D1 database and copy the returned `database_id` into `wrangler.jsonc`, replacing `REPLACE_WITH_D1_DATABASE_ID`:

   ```sh
   npm run d1:create
   ```

3. Create a Cloudflare Pages project named `flame-sales` (in the dashboard or with `npx wrangler pages project create flame-sales --production-branch <your-branch>`). Configure a Cloudflare Access application and policy to protect the Pages hostname.

4. Create the D1 schema and initial product catalog, then deploy:

   ```sh
   npm run d1:migrate:remote
   npm run deploy:cloudflare
   ```

   The deploy command builds `dist/` and publishes it to the Pages project. `/api/*` is handled by the Pages Function and uses the D1 binding in `wrangler.jsonc`.

The Cloudflare database starts with the supported product catalog but no customers, orders, or chat messages. If your local data is in SQLite, migrate it only after setting up the remote D1 database and **before entering production data**:

```sh
python scripts/export-sqlite-to-d1.py backend/flame.db
npx wrangler d1 execute flame-sales --remote --file=backend/d1-import.sql
```

The generated SQL contains private customer and WhatsApp data, replaces rows in the destination tables, and is ignored by Git. Run it only against a fresh D1 database; never publish or share that generated file.

## Develop

For the Cloudflare backend and local D1:

```sh
npm run d1:migrate:local
npm run dev:cloudflare
```

`dev:cloudflare` builds the frontend and starts the Pages Functions runtime locally. The original combined Python/FastAPI and Vite workflow is also available:

```sh
npm run start:all
```

It starts Vite at `http://localhost:5173` and FastAPI at `http://localhost:8000`. The launcher initializes the local SQLite database; first run may download Python dependencies. Run the backend tests from the project directory with:

```sh
cd backend
python -m unittest discover -s tests -v
```

To build the Windows desktop installer, install the backend requirements in `backend/.venv-runtime`, install PyInstaller there, then run:

```sh
npm install
backend/.venv-runtime/Scripts/python.exe -m pip install pyinstaller
npm run desktop:dist
```

The installer is written to `release/Flame Sales Setup 1.0.0.exe`. The desktop app keeps its working database in the current Windows user's application data folder.

To import another WhatsApp export into the local FastAPI database, run from the project root:

```sh
cd backend
python -m app.import_whatsapp "../../WhatsApp Chat with Dad.txt"
```

Chat entries are forecast signals, not confirmed orders. The importer adds customers when a phone number appears with a supported cylinder size.

To import a WhatsApp export directly into Cloudflare D1, generate SQL and apply it to the remote database:

```sh
cd backend
python -m app.import_whatsapp "../../WhatsApp Chat with Dad.txt" --d1-output d1-whatsapp-import.sql
cd ..
npx wrangler d1 execute flame-sales --remote --file=backend/d1-whatsapp-import.sql
```

The generated file contains private chat and contact data, is ignored by Git, and can be safely applied again for the same export.

## Dashboard and API

The dashboard supports recording orders, reviewing customers and products, and estimating repeat demand from recorded orders and matching WhatsApp activity. Estimates are not confirmed deliveries. The catalog is limited to 5, 12, 17, and 19 kg cylinders.

The Cloudflare API preserves the frontend's existing routes:

- `GET /api/dashboard` — forecasts, customer activity, and recent order signals.
- `GET|POST /api/orders` — list and record customer orders.
- `GET|POST /api/customers` — list customer follow-up segments and create customers.
- `GET|POST /api/products` — list or add catalog products.
- `GET /api/health` — API health check.

The supplied ZIP includes a local SQLite database with customer contact details and imported chat messages. Keep the archive private and do not publish it.
