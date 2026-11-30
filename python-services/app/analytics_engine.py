from typing import List
from .models import (
    AgingLotInput,
    AnalyticsOverviewRequest,
    DowntimeLogInput,
    ProductionRunInput,
    SupplierMetricInput,
)

DEFAULT_SUPPLIERS = [
    SupplierMetricInput(code="SUP-001", name="Apex Alloys Corp", on_time_rate=96.4, defect_rate=0.85, total_orders=28, total_spend=148000),
    SupplierMetricInput(code="SUP-002", name="NovaTech Semiconductors", on_time_rate=92.1, defect_rate=1.35, total_orders=19, total_spend=94500),
    SupplierMetricInput(code="SUP-003", name="Meridian Polymers Ltd", on_time_rate=88.5, defect_rate=2.10, total_orders=14, total_spend=42300),
]

DEFAULT_AGING_LOTS = [
    AgingLotInput(sku="RM-STL-316", name="Stainless Steel 316L Sheet", quantity=1850, unit_cost=14.5, age_days=14),
    AgingLotInput(sku="RM-COP-99", name="Electrolytic Copper Coil", quantity=420, unit_cost=22.0, age_days=22),
    AgingLotInput(sku="CMP-PCB-V4", name="Industrial Controller PCB v4", quantity=240, unit_cost=48.0, age_days=41),
    AgingLotInput(sku="RM-POLY-HD", name="Thermal Shield Polymer Resin", quantity=165, unit_cost=9.75, age_days=68),
    AgingLotInput(sku="FG-SRV-900", name="ApexDrive Servo Actuator S900", quantity=65, unit_cost=340.0, age_days=9),
]

DEFAULT_RUNS = [
    ProductionRunInput(wo_number="WO-2026-498", planned_qty=40, produced_qty=39, defective_qty=1),
    ProductionRunInput(wo_number="WO-2026-499", planned_qty=25, produced_qty=25, defective_qty=0),
    ProductionRunInput(wo_number="WO-2026-501", planned_qty=30, produced_qty=30, defective_qty=0),
]

DEFAULT_DOWNTIME = [
    DowntimeLogInput(line_name="CNC-Line-A", reason="Spindle bearing thermal alert", duration_minutes=42),
    DowntimeLogInput(line_name="Assembly-Cell-2", reason="Pneumatic feeder recalibration", duration_minutes=18),
    DowntimeLogInput(line_name="Paint-Cure-1", reason="Scheduled filter swap", duration_minutes=25),
]


def compute_supplier_performance(suppliers: List[SupplierMetricInput]) -> List[dict]:
    scored = []
    for s in suppliers:
        # Composite score: 65% on-time delivery + 35% quality (100 - defect_rate*10)
        quality_score = max(0.0, 100.0 - s.defect_rate * 10.0)
        composite = round(0.65 * s.on_time_rate + 0.35 * quality_score, 2)
        tier = "Tier-1 Strategic" if composite >= 93 else "Tier-2 Approved" if composite >= 85 else "Watchlist"
        scored.append(
            {
                "code": s.code,
                "name": s.name,
                "on_time_rate": s.on_time_rate,
                "defect_rate": s.defect_rate,
                "composite_score": composite,
                "tier": tier,
                "total_orders": s.total_orders,
                "total_spend": s.total_spend,
            }
        )
    return sorted(scored, key=lambda x: x["composite_score"], reverse=True)


def compute_inventory_aging(lots: List[AgingLotInput]) -> dict:
    buckets = {"0_30_days": 0.0, "31_60_days": 0.0, "61_90_days": 0.0, "90_plus_days": 0.0}
    items = []
    for lot in lots:
        val = round(lot.quantity * lot.unit_cost, 2)
        if lot.age_days <= 30:
            bucket = "0_30_days"
        elif lot.age_days <= 60:
            bucket = "31_60_days"
        elif lot.age_days <= 90:
            bucket = "61_90_days"
        else:
            bucket = "90_plus_days"
        buckets[bucket] = round(buckets[bucket] + val, 2)
        items.append({"sku": lot.sku, "name": lot.name, "age_days": lot.age_days, "value_usd": val, "bucket": bucket})
    return {"buckets_usd": buckets, "items": items}


def compute_production_yield(runs: List[ProductionRunInput]) -> dict:
    total_planned = sum(r.planned_qty for r in runs)
    total_produced = sum(r.produced_qty for r in runs)
    total_defective = sum(r.defective_qty for r in runs)
    good_units = max(0.0, total_produced - total_defective)
    first_pass_yield = round((good_units / total_produced) * 100, 2) if total_produced > 0 else 100.0
    schedule_adherence = round((total_produced / total_planned) * 100, 2) if total_planned > 0 else 100.0
    return {
        "total_planned": total_planned,
        "total_produced": total_produced,
        "total_defective": total_defective,
        "first_pass_yield_pct": first_pass_yield,
        "schedule_adherence_pct": schedule_adherence,
        "runs": [r.model_dump() for r in runs],
    }


def compute_downtime_summary(logs: List[DowntimeLogInput]) -> dict:
    total_minutes = sum(l.duration_minutes for l in logs)
    by_line: dict[str, int] = {}
    for l in logs:
        by_line[l.line_name] = by_line.get(l.line_name, 0) + l.duration_minutes
    return {
        "total_downtime_minutes": total_minutes,
        "by_line": [{"line_name": k, "minutes": v} for k, v in sorted(by_line.items(), key=lambda x: x[1], reverse=True)],
        "events": [l.model_dump() for l in logs],
    }


def compute_analytics_overview(req: AnalyticsOverviewRequest) -> dict:
    suppliers = req.suppliers or DEFAULT_SUPPLIERS
    lots = req.aging_lots or DEFAULT_AGING_LOTS
    runs = req.production_runs or DEFAULT_RUNS
    downtime = req.downtime_logs or DEFAULT_DOWNTIME
    fulfillment_rate = round((req.orders_fulfilled_on_time / req.total_orders_due) * 100, 2)

    return {
        "supplier_performance": compute_supplier_performance(suppliers),
        "inventory_aging": compute_inventory_aging(lots),
        "production_yield": compute_production_yield(runs),
        "order_fulfillment": {
            "total_orders_due": req.total_orders_due,
            "orders_fulfilled_on_time": req.orders_fulfilled_on_time,
            "on_time_fulfillment_pct": fulfillment_rate,
        },
        "downtime": compute_downtime_summary(downtime),
    }
