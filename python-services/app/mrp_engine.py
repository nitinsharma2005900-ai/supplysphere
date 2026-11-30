import time
from typing import List
from .models import (
    DemandForecastRequest,
    DemandForecastResponse,
    MrpPlanRequest,
    MrpPlanResponse,
    ShortageItem,
)


def compute_mrp_plan(req: MrpPlanRequest) -> MrpPlanResponse:
    inv_map = {item.sku: item for item in req.inventory}
    shortages: List[ShortageItem] = []
    feasible = True

    for line in req.bom_lines:
        stock = inv_map.get(line.sku)
        if not stock:
            gross = round(req.target_quantity * line.required_per_unit * (1 + line.scrap_factor_pct / 100), 3)
            feasible = False
            shortages.append(
                ShortageItem(
                    sku=line.sku,
                    name=f"Unknown SKU ({line.sku})",
                    gross_requirement=gross,
                    available_stock=0.0,
                    on_order=0.0,
                    net_shortage=gross,
                    recommended_order_qty=gross,
                    estimated_order_cost=0.0,
                    reorder_triggered=True,
                    lead_time_days=7,
                    explanation=f"SKU {line.sku} has no inventory record; full gross requirement ({gross}) must be procured.",
                )
            )
            continue

        gross = round(
            req.target_quantity * line.required_per_unit * (1 + line.scrap_factor_pct / 100), 3
        )
        available = max(0.0, round(stock.on_hand - stock.reserved, 3))
        projected_after = available + stock.on_order - gross
        net_shortage = max(0.0, round(gross - available - stock.on_order, 3))
        reorder_triggered = projected_after < stock.reorder_point or net_shortage > 0

        if net_shortage > 0:
            feasible = False

        # Recommended order covers net shortage + safety stock buffer if below reorder point
        recommended_qty = net_shortage
        if reorder_triggered and projected_after < stock.safety_stock:
            recommended_qty = round(net_shortage + max(0.0, stock.safety_stock - max(0.0, projected_after)), 3)

        explanation = (
            f"Gross={gross} (incl. {line.scrap_factor_pct}% scrap). "
            f"Available={available} (OnHand {stock.on_hand} - Reserved {stock.reserved}), OnOrder={stock.on_order}. "
        )
        if net_shortage > 0:
            explanation += f"Shortage of {net_shortage} units; order {recommended_qty} units (Lead time: {stock.lead_time_days}d)."
        elif reorder_triggered:
            explanation += f"Projected stock ({round(projected_after, 2)}) falls below reorder point ({stock.reorder_point}); replenishment advised."
        else:
            explanation += "Sufficient stock available above reorder point."

        shortages.append(
            ShortageItem(
                sku=stock.sku,
                name=stock.name,
                gross_requirement=gross,
                available_stock=available,
                on_order=stock.on_order,
                net_shortage=net_shortage,
                recommended_order_qty=recommended_qty,
                estimated_order_cost=round(recommended_qty * stock.unit_cost, 2),
                reorder_triggered=reorder_triggered,
                lead_time_days=stock.lead_time_days,
                explanation=explanation,
            )
        )

    required_days = round(req.target_quantity / req.daily_capacity_units, 2)
    utilization_pct = round(min(100.0, (required_days / req.horizon_days) * 100), 2)

    assumptions = [
        f"BOM scrap factors applied per component line.",
        f"Available stock = On-Hand - Reserved; open POs included as On-Order.",
        f"Plant daily capacity baseline = {req.daily_capacity_units} units/day over {req.horizon_days}-day horizon.",
        "Reorder triggered when projected post-run inventory drops below configured reorder_point.",
    ]

    return MrpPlanResponse(
        finished_sku=req.finished_sku,
        target_quantity=req.target_quantity,
        feasible_without_procurement=feasible,
        required_production_days=required_days,
        capacity_utilization_pct=utilization_pct,
        shortages=shortages,
        assumptions=assumptions,
    )


def compute_demand_forecast(req: DemandForecastRequest) -> DemandForecastResponse:
    data = req.historical_monthly_demand
    n = len(data)
    avg = round(sum(data) / n, 2)

    # Simple linear regression slope over monthly index 0..n-1
    x_mean = (n - 1) / 2.0
    num = sum((i - x_mean) * (y - avg) for i, y in enumerate(data))
    den = sum((i - x_mean) ** 2 for i in range(n)) or 1.0
    slope = round(num / den, 2)

    forecasted = []
    for m in range(1, req.forecast_months + 1):
        idx = (n - 1) + m
        pred = max(0.0, round(avg + slope * (idx - x_mean), 1))
        forecasted.append(
            {
                "month_offset": f"M+{m}",
                "predicted_demand": pred,
                "lower_bound": max(0.0, round(pred * 0.9, 1)),
                "upper_bound": round(pred * 1.1, 1),
            }
        )

    return DemandForecastResponse(
        sku=req.sku,
        baseline_average=avg,
        trend_slope=slope,
        forecasted_months=forecasted,
        assumptions=[
            f"Computed from {n} historical monthly observations using OLS linear trend.",
            "Confidence band set at +/- 10% for safety-stock planning.",
        ],
    )


def run_mrp_benchmark(iterations: int = 200) -> dict:
    from .models import BomRequirementInput, MaterialStockInput

    sample = MrpPlanRequest(
        finished_sku="FG-SRV-900",
        target_quantity=100,
        bom_lines=[
            BomRequirementInput(sku="RM-STL-316", required_per_unit=4.5, scrap_factor_pct=2.0),
            BomRequirementInput(sku="RM-COP-99", required_per_unit=0.85, scrap_factor_pct=1.5),
            BomRequirementInput(sku="CMP-PCB-V4", required_per_unit=1.0, scrap_factor_pct=0.0),
        ],
        inventory=[
            MaterialStockInput(sku="RM-STL-316", name="Steel 316L", on_hand=1850, reserved=0, on_order=0, reorder_point=500, safety_stock=200, unit_cost=14.5),
            MaterialStockInput(sku="RM-COP-99", name="Copper Coil", on_hand=420, reserved=0, on_order=500, reorder_point=300, safety_stock=120, unit_cost=22.0),
            MaterialStockInput(sku="CMP-PCB-V4", name="Controller PCB", on_hand=240, reserved=0, on_order=150, reorder_point=150, safety_stock=60, unit_cost=48.0),
        ],
    )
    t0 = time.perf_counter()
    for _ in range(iterations):
        compute_mrp_plan(sample)
    elapsed_ms = round((time.perf_counter() - t0) * 1000, 2)
    return {"iterations": iterations, "total_ms": elapsed_ms, "avg_ms_per_plan": round(elapsed_ms / iterations, 4)}
