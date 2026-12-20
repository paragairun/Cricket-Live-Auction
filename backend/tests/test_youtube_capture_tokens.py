from datetime import timedelta

from app.core.security import (
    create_access_token,
    create_capture_token,
    decode_token,
    decode_token_claims,
)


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
