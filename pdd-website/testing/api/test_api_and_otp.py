import os
import time
import uuid
import pytest
import requests

BASE_URL = os.environ.get("NEUROSIGNAL_API_URL", "http://localhost:5000/api").rstrip("/")


@pytest.fixture(scope="module")
def master_session():
    res = requests.post(
        f"{BASE_URL}/auth/login-key",
        json={"clinicalKey": "NS-884920", "email": "auditor@neurosignal.org"},
        timeout=15,
    )
    assert res.status_code == 200, res.text
    data = res.json()
    assert data.get("token")
    assert data["user"]["hospitalId"] == "HOSP-MASTER"
    return data


class TestClinicalApiAndOtp:

    def test_health_operational(self):
        """API-001: Express Hub Health Endpoint"""
        res = requests.get(f"{BASE_URL}/health", timeout=15)
        assert res.status_code == 200
        data = res.json()
        assert data.get("status") == "Operational"

    def test_login_key_master_node(self, master_session):
        """API-002: Master Key NS-884920 JWT Handshake"""
        assert isinstance(master_session["token"], str)
        assert master_session["user"]["clinicalKey"] == "NS-884920"

    def test_login_key_rejects_invalid_key(self):
        """API-003: Reject Invalid Clinical Key"""
        res = requests.post(
            f"{BASE_URL}/auth/login-key",
            json={"clinicalKey": "NS-000000", "email": "auditor@neurosignal.org"},
            timeout=15,
        )
        assert res.status_code in (401, 403)

    def test_practitioner_otp_send_and_login(self):
        """API-004: Practitioner 6-Digit Email OTP Send & Login Flow"""
        email = f"ci.practitioner.{uuid.uuid4().hex[:6]}@neurosignal.org"
        send_res = requests.post(f"{BASE_URL}/otp/send", json={"email": email}, timeout=20)
        assert send_res.status_code == 200, send_res.text
        send_data = send_res.json()
        assert send_data.get("success") is True
        code = send_data.get("code")
        assert code and len(str(code)) == 6, f"Expected fallback code in CI mode, got: {send_data}"

        bad_res = requests.post(
            f"{BASE_URL}/auth/otp-login",
            json={"email": email, "otp": "000000"},
            timeout=15,
        )
        assert bad_res.status_code == 401

        ok_res = requests.post(
            f"{BASE_URL}/auth/otp-login",
            json={"email": email, "otp": str(code)},
            timeout=15,
        )
        assert ok_res.status_code == 200, ok_res.text
        ok_data = ok_res.json()
        assert ok_data.get("token")
        assert ok_data["user"]["email"] == email

    def test_patient_admission_and_registry(self, master_session):
        """API-005: Admit Patient & Verify Registry Persistence"""
        headers = {"Authorization": f"Bearer {master_session['token']}"}
        mrn = f"MRN-CI-{int(time.time()) % 100000}"
        create_res = requests.post(
            f"{BASE_URL}/patients",
            headers=headers,
            json={
                "patientId": mrn,
                "name": "CI Test Patient",
                "age": 45,
                "department": "Neurology",
                "hospitalId": "HOSP-MASTER",
            },
            timeout=15,
        )
        assert create_res.status_code in (200, 201), create_res.text

        list_res = requests.get(f"{BASE_URL}/patients/HOSP-MASTER", headers=headers, timeout=15)
        assert list_res.status_code == 200
        patients = list_res.json()
        assert any(p.get("patientId") == mrn for p in patients)

    def test_session_commit_and_archive(self, master_session):
        """API-006: Commit Signal Session & Verify Clinical Archive"""
        headers = {"Authorization": f"Bearer {master_session['token']}"}
        mrn = f"MRN-SES-{int(time.time()) % 100000}"
        commit_res = requests.post(
            f"{BASE_URL}/sessions",
            headers=headers,
            json={
                "patientId": mrn,
                "patientName": "CI Session Patient",
                "testType": "EEG",
                "durationSeconds": 12,
                "quality": 98,
                "findings": "Normal baseline rhythm",
                "hospitalId": "HOSP-MASTER",
            },
            timeout=15,
        )
        assert commit_res.status_code in (200, 201), commit_res.text

        archive_res = requests.get(f"{BASE_URL}/sessions/HOSP-MASTER", headers=headers, timeout=15)
        assert archive_res.status_code == 200
        sessions = archive_res.json()
        assert any(s.get("patientId") == mrn for s in sessions)

    def test_payments_status_and_free_tier(self):
        """API-007: Billing Gateway Status & Free Tier Checkout Session"""
        status_res = requests.get(f"{BASE_URL}/payments/status", timeout=15)
        assert status_res.status_code == 200
        assert status_res.json().get("provider") == "stripe"

        free_res = requests.post(
            f"{BASE_URL}/payments/create-checkout-session",
            json={"priceId": "free", "email": "auditor@neurosignal.org", "hospitalId": "HOSP-MASTER"},
            timeout=15,
        )
        assert free_res.status_code == 200
        assert free_res.json().get("success") is True
