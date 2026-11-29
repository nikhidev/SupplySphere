# SupplySphere architecture

```mermaid
flowchart LR
  Browser --> Next["Next.js App Router"]
  Next --> API["Express and Zod"]
  API --> DB["PostgreSQL"]
  API --> Planning["FastAPI planning and analytics"]
```

```mermaid
erDiagram
  ACCOUNTS ||--o{ SESSIONS : authenticates
  SUPPLIERS ||--o{ PURCHASE_ORDERS : receives
  PURCHASE_ORDERS ||--|| PURCHASE_LINES : contains
  PURCHASE_ORDERS ||--o| RECEIPTS : records
  WAREHOUSES ||--o{ BINS : contains
  BINS ||--o{ LOTS : stores
  ITEMS ||--o{ LOTS : stocks
  BOMS ||--o{ BOM_LINES : defines
  BOMS ||--o{ WORK_ORDERS : plans
  WORK_ORDERS ||--o{ RESERVATIONS : allocates
  LOTS ||--o{ RESERVATIONS : supplies
  LOTS ||--o{ LEDGER : records
  LOTS ||--o| INSPECTIONS : reviews
  LOTS ||--o{ DISPATCHES : ships
```

```mermaid
sequenceDiagram
  Planner->>API: Release work order
  API->>Database: Lock order and FIFO input lots
  API->>Database: Reserve entire BOM or roll back
  Warehouse->>API: Complete work order
  API->>Database: Consume lots and create held output
  Quality->>API: Record inspection
  Warehouse->>API: Dispatch released batch
  API->>Database: Write dispatch and stock ledger together
```

Raw quantities use integer base units. Steel kg converts to g using a factor of 1,000. Each drive housing consumes 500 g of steel and four bolts. Reservations reduce allocatable quantities while the on-hand balance stays fixed until consumption. Input links stay available after completion. The ledger's sum for each lot equals its physical balance in the tested flows.

FastAPI uses 30-day material consumption as a naive next-month baseline, seven days of recent average usage as the reorder point, and a simple 100-unit planning capacity. Supplier on-time and inspection pass rates are indicative. OEE, detailed downtime, real transport tracking, and sophisticated forecasts are outside this local implementation.
