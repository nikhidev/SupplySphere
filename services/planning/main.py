import os
from math import ceil
from secrets import compare_digest
from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

app = FastAPI(title="SupplySphere planning")

def authenticate(x_service_key: str = Header(default="")):
    secret = os.getenv("SERVICE_KEY", "")
    if not secret or not compare_digest(secret.encode(), x_service_key.encode()):
        raise HTTPException(401, "Service key required")

class Material(BaseModel):
    id: str
    name: str
    uom: str
    available: int = Field(ge=0)
    demand: int = Field(ge=0)
    used: int = Field(ge=0)

class Inputs(BaseModel):
    materials: list[Material] = Field(max_length=1000)
    stats: dict[str, int] = Field(max_length=30)
    lead_days: int = Field(default=7, ge=0, le=365)
    capacity: int = Field(default=100, ge=0)

@app.get("/health")
def health():
    return {"status": "ok"}

@app.post("/plan", dependencies=[Depends(authenticate)])
def plan(data: Inputs):
    materials = [{**row.model_dump(), "shortage": max(0, row.demand-row.available),
                  "reorder": ceil(row.used*data.lead_days/30), "forecast": row.used}
                 for row in data.materials]
    stats = data.stats
    def rate(numerator, denominator):
        return round(100*stats.get(numerator, 0)/stats[denominator], 1) if stats.get(denominator, 0) else None
    return {"materials": materials,
            "stats": stats, "capacity": max(0,data.capacity-stats.get("scheduled",0)),
            "rates": {"on_time_supplier_percent": rate("on_time","receipts"),
                      "inspection_pass_percent": rate("passed","inspected")},
            "source": "FastAPI"}
