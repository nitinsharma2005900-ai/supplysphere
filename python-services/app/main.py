from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from .models import (
    AnalyticsOverviewRequest,
    DemandForecastRequest,
    MrpPlanRequest,
    BomRequirementInput,
    MaterialStockInput,
)
from .mrp_engine import compute_demand_forecast, compute_mrp_plan, run_mrp_benchmark
from .analytics_engine import compute_analytics_overview

app = FastAPI(
    title="SupplySphere MRP & Operations Analytics Service",
    version="1.0.0",
    description="Python FastAPI service for MRP planning, demand forecasting, capacity analysis, and operations analytics.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
def health():
    return {"status": "ok", "service": "supplysphere-python-mrp-analytics"}


@app.get("/ready")
def ready():
    return {"status": "ready"}


@app.post("/api/v1/mrp/plan")
def mrp_plan(req: MrpPlanRequest):
    return {"success": True, "data": compute_mrp_plan(req)}


@app.get("/api/v1/mrp/sample")
def mrp_sample():
    sample = MrpPlanRequest(
        finished_sku="FG-SRV-900",
        target_quantity=80,
        bom_lines=[
            BomRequirementInput(sku="RM-STL-316", required_per_unit=4.5, scrap_factor_pct=2.0),
            BomRequirementInput(sku="RM-COP-99", required_per_unit=0.85, scrap_factor_pct=1.5),
            BomRequirementInput(sku="CMP-PCB-V4", required_per_unit=1.0, scrap_factor_pct=0.0),
        ],
        inventory=[
            MaterialStockInput(sku="RM-STL-316", name="Stainless Steel 316L Sheet", on_hand=1850, reserved=0, on_order=0, reorder_point=500, safety_stock=200, lead_time_days=5, unit_cost=14.5),
            MaterialStockInput(sku="RM-COP-99", name="Electrolytic Copper Coil", on_hand=420, reserved=0, on_order=500, reorder_point=300, safety_stock=120, lead_time_days=6, unit_cost=22.0),
            MaterialStockInput(sku="CMP-PCB-V4", name="Industrial Controller PCB v4", on_hand=65, reserved=0, on_order=0, reorder_point=150, safety_stock=60, lead_time_days=8, unit_cost=48.0),
        ],
    )
    return {"success": True, "data": compute_mrp_plan(sample)}


@app.post("/api/v1/mrp/forecast")
def mrp_forecast(req: DemandForecastRequest):
    return {"success": True, "data": compute_demand_forecast(req)}


@app.get("/api/v1/mrp/benchmark")
def mrp_benchmark():
    return {"success": True, "data": run_mrp_benchmark()}


@app.post("/api/v1/analytics/overview")
def analytics_overview(req: AnalyticsOverviewRequest):
    return {"success": True, "data": compute_analytics_overview(req)}


@app.get("/api/v1/analytics/overview")
def analytics_overview_default():
    return {"success": True, "data": compute_analytics_overview(AnalyticsOverviewRequest())}
