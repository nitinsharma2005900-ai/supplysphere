from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)


def test_health_and_ready():
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"
    assert client.get("/ready").status_code == 200


def test_mrp_plan_shortage_and_explainable_assumptions():
    payload = {
        "finished_sku": "FG-SRV-900",
        "target_quantity": 100,
        "bom_lines": [
            {"sku": "RM-STL-316", "required_per_unit": 5.0, "scrap_factor_pct": 10.0},
            {"sku": "CMP-PCB-V4", "required_per_unit": 1.0, "scrap_factor_pct": 0.0},
        ],
        "inventory": [
            {
                "sku": "RM-STL-316",
                "name": "Steel 316L",
                "on_hand": 1000,
                "reserved": 100,
                "on_order": 0,
                "reorder_point": 300,
                "safety_stock": 100,
                "lead_time_days": 5,
                "unit_cost": 14.5,
            },
            {
                "sku": "CMP-PCB-V4",
                "name": "Controller PCB",
                "on_hand": 40,
                "reserved": 0,
                "on_order": 20,
                "reorder_point": 50,
                "safety_stock": 20,
                "lead_time_days": 8,
                "unit_cost": 48.0,
            },
        ],
        "daily_capacity_units": 25,
        "horizon_days": 10,
    }
    res = client.post("/api/v1/mrp/plan", json=payload)
    assert res.status_code == 200
    data = res.json()["data"]
    assert data["feasible_without_procurement"] is False
    assert data["required_production_days"] == 4.0
    assert data["capacity_utilization_pct"] == 40.0
    pcb = next(s for s in data["shortages"] if s["sku"] == "CMP-PCB-V4")
    assert pcb["net_shortage"] == 40.0
    assert pcb["reorder_triggered"] is True
    assert "Shortage of 40.0" in pcb["explanation"]


def test_mrp_invalid_input_rejected():
    res = client.post("/api/v1/mrp/plan", json={"finished_sku": "X", "target_quantity": -5, "bom_lines": [], "inventory": []})
    assert res.status_code == 422


def test_demand_forecast_and_benchmark():
    res = client.post(
        "/api/v1/mrp/forecast",
        json={"sku": "FG-SRV-900", "historical_monthly_demand": [40, 45, 52, 60], "forecast_months": 3},
    )
    assert res.status_code == 200
    assert len(res.json()["data"]["forecasted_months"]) == 3
    assert res.json()["data"]["trend_slope"] > 0

    bench = client.get("/api/v1/mrp/benchmark")
    assert bench.status_code == 200
    assert bench.json()["data"]["iterations"] == 200


def test_analytics_overview():
    res = client.get("/api/v1/analytics/overview")
    assert res.status_code == 200
    data = res.json()["data"]
    assert len(data["supplier_performance"]) == 3
    assert data["production_yield"]["first_pass_yield_pct"] > 90
    assert data["order_fulfillment"]["on_time_fulfillment_pct"] > 90
