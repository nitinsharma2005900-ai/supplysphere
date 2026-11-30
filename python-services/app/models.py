from typing import List, Optional
from pydantic import BaseModel, Field


class MaterialStockInput(BaseModel):
    sku: str = Field(..., min_length=2)
    name: str
    on_hand: float = Field(..., ge=0)
    reserved: float = Field(0, ge=0)
    on_order: float = Field(0, ge=0)
    reorder_point: float = Field(..., ge=0)
    safety_stock: float = Field(0, ge=0)
    lead_time_days: int = Field(5, ge=0)
    unit_cost: float = Field(..., ge=0)


class BomRequirementInput(BaseModel):
    sku: str
    required_per_unit: float = Field(..., gt=0)
    scrap_factor_pct: float = Field(0, ge=0, lt=100)


class MrpPlanRequest(BaseModel):
    finished_sku: str
    target_quantity: float = Field(..., gt=0)
    bom_lines: List[BomRequirementInput]
    inventory: List[MaterialStockInput]
    daily_capacity_units: float = Field(25.0, gt=0)
    horizon_days: int = Field(14, ge=1, le=365)


class ShortageItem(BaseModel):
    sku: str
    name: str
    gross_requirement: float
    available_stock: float
    on_order: float
    net_shortage: float
    recommended_order_qty: float
    estimated_order_cost: float
    reorder_triggered: bool
    lead_time_days: int
    explanation: str


class MrpPlanResponse(BaseModel):
    finished_sku: str
    target_quantity: float
    feasible_without_procurement: bool
    required_production_days: float
    capacity_utilization_pct: float
    shortages: List[ShortageItem]
    assumptions: List[str]


class DemandForecastRequest(BaseModel):
    sku: str
    historical_monthly_demand: List[float] = Field(..., min_length=3)
    forecast_months: int = Field(3, ge=1, le=12)


class DemandForecastResponse(BaseModel):
    sku: str
    baseline_average: float
    trend_slope: float
    forecasted_months: List[dict]
    assumptions: List[str]


class SupplierMetricInput(BaseModel):
    code: str
    name: str
    on_time_rate: float = Field(..., ge=0, le=100)
    defect_rate: float = Field(..., ge=0, le=100)
    total_orders: int = Field(0, ge=0)
    total_spend: float = Field(0, ge=0)


class AgingLotInput(BaseModel):
    sku: str
    name: str
    quantity: float = Field(..., ge=0)
    unit_cost: float = Field(..., ge=0)
    age_days: int = Field(..., ge=0)


class ProductionRunInput(BaseModel):
    wo_number: str
    planned_qty: float = Field(..., gt=0)
    produced_qty: float = Field(..., ge=0)
    defective_qty: float = Field(0, ge=0)


class DowntimeLogInput(BaseModel):
    line_name: str
    reason: str
    duration_minutes: int = Field(..., ge=0)


class AnalyticsOverviewRequest(BaseModel):
    suppliers: Optional[List[SupplierMetricInput]] = None
    aging_lots: Optional[List[AgingLotInput]] = None
    production_runs: Optional[List[ProductionRunInput]] = None
    downtime_logs: Optional[List[DowntimeLogInput]] = None
    total_orders_due: int = Field(42, ge=1)
    orders_fulfilled_on_time: int = Field(39, ge=0)
