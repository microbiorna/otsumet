"""The assistant turns words into parameters. It must never turn them into results."""

from __future__ import annotations

import json

import pytest
from engine.modules import ai_orchestrator as ai
from engine.schemas import ImageInfo, Recipe


@pytest.fixture
def stack(client) -> ImageInfo:
    return ImageInfo.model_validate(client.post("/demo", json={"kind": "immunofluorescence"}).json())


def test_turkish_cell_count(stack) -> None:
    r = ai.interpret("DAPI kanalında çekirdekleri say, yeşil kanalda pozitif hücre yüzdesini bul, 4. kesit, en az 100 piksel", stack).recipe
    p = r.immunofluorescence
    assert r.kind == "immunofluorescence" and p is not None
    assert (p.nuclear_channel, p.measure_channels, p.projection, p.z) == (0, [0, 1], "slice", 3)
    assert p.segmentation.min_area_px == 100 and [x.channel for x in p.positivity] == [1]


def test_english_cell_count(stack) -> None:
    p = ai.interpret("Count nuclei with the Triangle method on a max projection, no watershed, exclude edges, CTCF in the green channel", stack).recipe.immunofluorescence
    assert p is not None
    assert (p.projection, p.segmentation.method, p.segmentation.use_watershed, p.segmentation.exclude_edges) == ("max", "Triangle", False, True)


@pytest.mark.parametrize(
    "text",
    ["count nuclei, skip anything under 100 pixels", "count nuclei larger than 100 px", "count cells, min size 100 px", "çekirdekleri say, 100 pikselden küçük olanları atla", "hücreleri say, en az 100 piksel", "count nuclei, ignore those smaller than 100 px"],
)
def test_size_limits(stack, text) -> None:
    p = ai.interpret(text, stack).recipe.immunofluorescence
    assert p is not None and p.segmentation.min_area_px == 100


def test_blot_groups_and_loading_control() -> None:
    r = ai.interpret("Quantify the blot, normalize to GAPDH, lanes 1-2 are control, 3-4 siRNA, 5-6 Drug 1x").recipe
    p = r.western_blot
    assert p is not None
    assert p.lane_groups == ["Control", "Control", "siRNA", "siRNA", "Drug 1x", "Drug 1x"] and p.control_group == "Control"
    assert p.reference_band == "GAPDH" and p.method == "gel_analyzer"
    assert any("Gel Analyzer" in a for a in r.assumptions)


def test_turkish_blot() -> None:
    p = ai.interpret("Bantları rolling ball 40 ile ölç, aktine normalize et, 8 şerit").recipe.western_blot
    assert p is not None
    assert (p.method, p.rolling_radius, p.expected_lanes, p.reference_band) == ("rolling_ball", 40, 8, "β-actin")


def test_colocalization_by_color(stack) -> None:
    p = ai.interpret("Kolokalizasyon: yeşil ile macenta kanal, slice 4", stack).recipe.colocalization
    assert p is not None and (p.channel_a, p.channel_b, p.z) == (1, 2, 3)


@pytest.mark.parametrize("text", ["write me a poem", "bugün hava nasıl?"])
def test_unrelated_requests_are_declined(text) -> None:
    r = ai.interpret(text)
    assert not r.recipe.understood and r.recipe.kind is None and r.steps == []


def test_a_recipe_cannot_hold_a_measurement() -> None:
    """Every numeric field in the schema is a setting; none is a result."""
    schema = json.dumps(Recipe.model_json_schema())
    for word in ("raw_int_den", "ctcf", "pearson", "fold_change", "cell_count", '"mean"', '"count"'):
        assert word not in schema.replace('"mean"]', "") or word == '"mean"'
    with pytest.raises(ValueError):
        Recipe.model_validate({"understood": True, "kind": "immunofluorescence", "cell_count": 24})


def test_the_api_returns_no_results(client, stack) -> None:
    body = client.post("/assistant", json={"text": "How many nuclei are there?", "image_id": stack.id}).json()
    assert set(body) == {"recipe", "steps", "provider", "model", "warnings"}
    assert body["recipe"]["kind"] == "immunofluorescence" and "24" not in json.dumps(body)


# --------------------------------------------------------------------------- language models


def fake(monkeypatch, answer: str | Exception, seen: list[str] | None = None) -> None:
    def ask(text, image, model, api_key):
        if seen is not None:
            seen.append(ai._prompt(text, image))
        if isinstance(answer, Exception):
            raise answer
        return answer

    monkeypatch.setitem(ai._PROVIDERS, "anthropic", (ask, ai.ANTHROPIC_MODEL))


def test_model_recipe_is_used_when_valid(monkeypatch, stack) -> None:
    fake(monkeypatch, json.dumps({"understood": True, "kind": "immunofluorescence", "immunofluorescence": {"z": 2, "segmentation": {"method": "Li"}}, "assumptions": [], "message": "ok"}))
    r = ai.interpret("count cells", stack, provider="anthropic")
    assert r.provider == "anthropic" and r.recipe.immunofluorescence is not None and r.recipe.immunofluorescence.segmentation.method == "Li"


@pytest.mark.parametrize(
    "answer",
    [
        '{"understood": true, "kind": "immunofluorescence", "immunofluorescence": {"nuclear_channel": 9}}',
        '{"understood": true, "kind": "immunofluorescence", "immunofluorescence": {"z": 40}}',
        '{"understood": true, "kind": "immunofluorescence", "cell_count": 24}',
        '{"understood": true, "kind": "colocalization"}',
        "There are 24 cells in this image.",
        "",
        ai.AssistantError("Anthropic could not be reached."),
    ],
)
def test_bad_model_answers_fall_back_to_rules(monkeypatch, stack, answer) -> None:
    fake(monkeypatch, answer)
    r = ai.interpret("count nuclei", stack, provider="anthropic")
    assert r.provider == "rules" and r.warnings and r.recipe.kind == "immunofluorescence"
    assert "24" not in json.dumps(r.recipe.model_dump())


def test_models_get_metadata_but_no_pixels_or_file_names(monkeypatch, stack) -> None:
    seen: list[str] = []
    fake(monkeypatch, "{}", seen)
    ai.interpret("count nuclei", stack, provider="anthropic")
    assert '"DAPI"' in seen[0] and stack.name not in seen[0] and stack.sha256 not in seen[0] and str(stack.path) not in seen[0]


def test_api_key_is_never_echoed(client) -> None:
    r = client.post("/assistant", json={"text": "count nuclei", "provider": "openai", "api_key": "sk-secret-123", "model": "x"})
    assert "sk-secret-123" not in r.text


def test_anthropic_request_shape(monkeypatch, stack) -> None:
    """Pins the request to what current Claude models accept, without a network call."""
    import anthropic

    sent: dict = {}

    class Messages:
        def create(self, **kw):
            sent.update(kw)
            block = type("B", (), {"type": "text", "text": '{"understood": false, "message": "no"}'})()
            return type("R", (), {"stop_reason": "end_turn", "content": [block]})()

    monkeypatch.setattr(anthropic, "Anthropic", lambda **_: type("C", (), {"beta": type("Beta", (), {"messages": Messages()})()})())
    ai.interpret("hello", stack, provider="anthropic", api_key="k")
    assert sent["model"] == "claude-opus-5-6"
    assert sent["output_config"]["format"]["type"] == "json_schema"
    assert not {"temperature", "top_p", "tool_choice", "thinking"} & set(sent)
