from datetime import timedelta
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app.core.security import (
    create_access_token,
    create_capture_token,
    decode_token,
    decode_token_claims,
)
from app.core.deps import EVENT_SPECTATOR, event_roles_for_request


def test_capture_token_is_valid_access_token_for_its_service_user():
    token = create_capture_token("987", 42, timedelta(minutes=5))

    assert decode_token(token) == "987"
    claims = decode_token_claims(token)
    assert claims is not None
    assert claims["capture_event_id"] == 42
    assert claims["scope"] == "youtube_capture"


def test_normal_access_token_does_not_gain_capture_scope():
    token = create_access_token("987")
    claims = decode_token_claims(token)

    assert decode_token(token) == "987"
    assert claims is not None
    assert "capture_event_id" not in claims
    assert "scope" not in claims


def test_capture_token_only_grants_spectator_role_for_its_event():
    token = create_capture_token("987", 42)
    event = SimpleNamespace(admin_id=None, organizer_id=None, auctioneer_id=None)
    user = SimpleNamespace(id=987, has_role=lambda role: False)

    assert event_roles_for_request(42, event, user, token) == {EVENT_SPECTATOR}


def test_capture_token_is_rejected_for_another_event():
    token = create_capture_token("987", 42)
    event = SimpleNamespace(admin_id=None, organizer_id=None, auctioneer_id=None)
    user = SimpleNamespace(id=987, has_role=lambda role: False)

    with pytest.raises(HTTPException) as error:
        event_roles_for_request(43, event, user, token)

    assert error.value.status_code == 403
