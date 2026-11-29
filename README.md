# SupplySphere

SupplySphere is a manufacturing assessment project that connects purchasing, stock receipts, material reservation, production, quality and dispatch in one synthetic plant.

![SupplySphere planning dashboard showing a material shortage](docs/images/planning.png)

## Run locally

Use Node.js 20.9+, Python 3.12, npm and PowerShell. In the project folder:

```powershell
npm.cmd ci
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r services/planning/requirements.txt
pwsh -File ops/start-local.ps1 -Processing
```

Keep FastAPI running. In a second terminal run `pwsh -File ops/start-local.ps1`. Open [SupplySphere](http://127.0.0.1:4508/). The launcher generates unique role passwords in the ignored `.data/local-accounts.json` file. Use the role's username with its matching password. The portable profile stores PostgreSQL data in `.data/supplysphere`. With `DATABASE_URL` configured, it uses the native PostgreSQL server. Startup loads [schema.sql](db/schema.sql) and inserts fictional data.

## Walkthrough

1. Sign in as **Production planner** with username `planner`. Planning reports a 5,000 g steel shortage across two seeded orders.
2. Open **Work orders** and release the 30-unit order. The 20-unit order cannot reserve the remaining steel. The transaction leaves all of its material reservations untouched.
3. Sign out and sign in as **Warehouse operator** with username `warehouse`. Complete the released order and inspect **Trace batch**. The batch is on quality hold.
4. As **Quality inspector** with username `quality`, open the held batch, record a pass, and release it for dispatch.
5. As **Warehouse operator**, record a five-unit sandbox dispatch.
6. For purchasing, use `procurement` to draft an order, `finance` to approve it, `warehouse` to receive it, and `supplier` to see only Vertex Metals orders.

## Architecture and verification

Next.js and TanStack Query serve the six role workspaces. Express and Zod validate requests and own authoritative PostgreSQL state. FastAPI computes shortages, reorder points, a historical baseline, capacity and aggregate operations indicators from bounded inputs. The app uses hashed, revocable session tokens in HTTP-only cookies and verifies role permissions at each write.

The release transaction locks candidate material lots in stable order. Insufficient stock rolls back the entire release. Work completion converts reservations into stock ledger movements and creates a finished batch on quality hold. A quality pass makes the batch dispatchable. Purchase receipt and dispatch references support safe retries. Refer to [architecture](docs/architecture.md) and [incident procedures](docs/operations.md).

```powershell
npm.cmd test
.venv\Scripts\python.exe -m pytest -q services/planning
npm.cmd run build
npx.cmd playwright install chromium
npm.cmd run test:e2e
```

Set `TEST_DATABASE_URL` only for a disposable database. Browser tests use separate in-memory synthetic data. [OpenAPI](docs/openapi.json) and [Postman collection](docs/supplysphere.postman_collection.json) describe the request flows.

## Compose and limitations

Copy [.env.example](.env.example) to `.env`, set unique secrets and run `docker compose up --build -d`. The local review uses one plant, one bin, single-line purchase orders, full receipts, fixed BOM versions, and sandbox dispatch records. The supplier portal is scoped to the signed-in supplier. External supplier and shipping connections, barcode scanning, CSV/EDI intake, Redis workers, cloud deployment, and production multi-plant access controls remain pending.
