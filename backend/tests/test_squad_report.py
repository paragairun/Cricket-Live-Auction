from types import SimpleNamespace

from app.api.organizer import _squad_report_rows


def _player(player_id, name, age=30):
    return SimpleNamespace(
        id=player_id,
        name=name,
        age=age,
        batting_rating=8.0,
        bowling_rating=7.0,
        fielding_rating=6.0,
    )


def test_squad_report_counts_unpurchased_captain_once():
    captain = _player(1, "Captain")
    purchased = _player(2, "Batter")
    team = SimpleNamespace(
        id=10,
        name="Team A",
        captain_id=1,
        captain=captain,
        budget=100000,
        spent=25000,
        players=[SimpleNamespace(player_id=2, player=purchased, sold_price=25000)],
    )

    summary, players, team_rows = _squad_report_rows([team])

    assert summary[0]["player_count"] == 2
    assert summary[0]["purchased_count"] == 1
    assert summary[0]["spent"] == 25000
    assert [row["role"] for row in players] == ["Captain", "Player"]
    assert players[0]["purchase_price"] is None
    assert players[1]["purchase_price"] == 25000
    assert team_rows[0]["squad_count"] == 2


def test_squad_report_does_not_double_count_captain_if_already_purchased():
    captain = _player(1, "Captain")
    team = SimpleNamespace(
        id=10,
        name="Team A",
        captain_id=1,
        captain=captain,
        budget=100000,
        spent=10000,
        players=[SimpleNamespace(player_id=1, player=captain, sold_price=10000)],
    )

    summary, players, _ = _squad_report_rows([team])

    assert summary[0]["player_count"] == 1
    assert summary[0]["purchased_count"] == 1
    assert len(players) == 1
    assert players[0]["role"] == "Captain"
    assert players[0]["purchase_price"] == 10000
