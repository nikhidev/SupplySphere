from fastapi.testclient import TestClient
from main import app

client = TestClient(app)
headers = {"X-Service-Key": "test-only"}

def test_shortage_reorder_forecast_and_capacity(monkeypatch):
    monkeypatch.setenv("SERVICE_KEY","test-only")
    payload = {"materials":[{"id":"steel","name":"Steel","uom":"g","available":20000,"demand":25000,"used":3000}],
               "stats":{"scheduled":50,"passed":4,"inspected":5}}
    assert client.post("/plan",json=payload).status_code == 401
    result = client.post("/plan",json=payload,headers=headers).json()
    assert result["materials"][0]["shortage"] == 5000
    assert result["materials"][0]["reorder"] == 700
    assert result["materials"][0]["forecast"] == 3000
    assert result["capacity"] == 50
    assert result["rates"]["inspection_pass_percent"] == 80

def test_negative_counts_rejected(monkeypatch):
    monkeypatch.setenv("SERVICE_KEY","test-only")
    response = client.post("/plan",json={"materials":[{"id":"x","name":"X","uom":"g","available":-1,"demand":1,"used":0}],"stats":{}},headers=headers)
    assert response.status_code == 422
