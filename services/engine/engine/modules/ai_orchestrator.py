"""Turns a request in plain language into an analysis recipe the user can inspect.

The assistant never sees pixels and never returns numbers. Its only output is a ``Recipe``:
typed parameters that are validated here, shown to the user, and run by the deterministic
engine after approval. The built-in rule parser needs no network or key; language models are
optional and get the request text plus channel names, never image data.
"""

from __future__ import annotations

import json
import os
import re
from typing import Any

from pydantic import ValidationError

from engine.schemas import (
    AiProviderInfo,
    AiResponse,
    ColocalizationParams,
    ImageInfo,
    ImmunofluorescenceParams,
    PositivityRule,
    Recipe,
    WesternBlotParams,
)

ANTHROPIC_MODEL = "claude-opus-5-6"
OPENAI_MODEL = "gpt-5"
OLLAMA_MODEL = "llama3.1"
OLLAMA_URL = "http://127.0.0.1:11434"
OPENAI_URL = "https://api.openai.com/v1"


class AssistantError(RuntimeError):
    """The provider could not be used; the message is safe to show."""


# --------------------------------------------------------------------------- rule-based parser

_THRESHOLDS = {"otsu": "Otsu", "triangle": "Triangle", "üçgen": "Triangle", "yen": "Yen", "li": "Li", "isodata": "IsoData", "moments": "Moments"}
_LOADING = {
    "gapdh": "GAPDH", "β-actin": "β-actin", "beta-actin": "β-actin", "b-actin": "β-actin", "actin": "β-actin", "aktin": "β-actin",
    "tubulin": "Tubulin", "tübülin": "Tubulin", "vinculin": "Vinculin", "histone h3": "Histone H3", "lamin": "Lamin B1",
}
_COLORS = {
    "blue": r"\b(blue|mavi)\b", "green": r"\b(green|ye[sş]il)\b", "red": r"\b(red|k[ıi]rm[ıi]z[ıi])\b", "magenta": r"\b(magenta|macenta|pembe)\b",
}
_HEX = {"#3b82ff": "blue", "#22e36b": "green", "#ff4d3d": "red", "#ff3df0": "magenta"}

_WB = re.compile(r"\b(western|blot|wb|bands?|bant\w*|lanes?|şerit\w*|serit\w*|densitometr\w*|dansitometr\w*|loading control|yükleme kontrol\w*|gel|jel)\b", re.I)
_COLOC = re.compile(r"(co-?locali[sz]\w*|kolokali[sz]\w*|pearson|manders|costes|overlap|örtüşme)", re.I)
_IF = re.compile(
    r"\b(nucle\w*|nukle\w*|çekirde\w*|cekirde\w*|cells?|hücre\w*|hucre\w*|ctcf|immuno\w*|immün\w*|dapi|hoechst|fluoresc\w*|floresan\w*|positiv\w*|pozitif\w*|confocal|konfokal|count|say)\b", re.I,
)


def _lower(text: str) -> str:
    return text.replace("İ", "i").replace("I", "ı" if re.search(r"[çğışöüİ]", text) else "i").lower()


def _number(pattern: str, text: str) -> float | None:
    m = re.search(pattern, text, re.I)
    return float(m.group(1).replace(",", ".")) if m else None


def _channels(text: str, image: ImageInfo | None) -> list[int]:
    """Channels named in the text, in order of appearance: by name, dye color, or number."""
    hits: list[tuple[int, int]] = []
    if image:
        for ch in image.channels:
            name = ch.name.lower()
            if len(name) >= 2 and not name.startswith("channel ") and (i := text.find(name)) >= 0:
                hits.append((i, ch.index))
                continue
            color = _HEX.get(ch.color.lower())
            if color and (m := re.search(_COLORS[color], text)):
                hits.append((m.start(), ch.index))
    for m in re.finditer(r"(?:channels?|ch|c|kanal)\s*\.?\s*(\d)|(\d)\s*\.?\s*(?:kanal|channel)", text):
        index = int(m.group(1) or m.group(2)) - 1
        if index >= 0 and (image is None or index < len(image.channels)):
            hits.append((m.start(), index))
    return list(dict.fromkeys(i for _, i in sorted(hits)))


def _lane_groups(text: str) -> tuple[list[str], str | None]:
    """"lanes 1-2 are control, 3-4 siRNA" -> per-lane groups and the control group."""
    assigned: dict[int, str] = {}
    pattern = re.compile(
        r"(?:lanes?|şerit(?:ler)?|serit(?:ler)?)?\s*(\d+)\s*(?:-|–|to|ile|ve|and|,)\s*(\d+)\s*(?:are|is|=|:|numaralı|)?\s*(?:the\s+)?([a-zçğıöşü][\wçğıöşü+/.-]*(?:\s\d+x)?)", re.I,
    )
    stop = {"lane", "lanes", "şerit", "şeritler", "are", "is", "and", "ve", "px", "pixel", "pixels", "piksel"}
    for m in pattern.finditer(text):
        a, b, name = int(m.group(1)), int(m.group(2)), m.group(3)
        if name.lower() in stop or not 1 <= a <= b <= 60:
            continue
        for i in range(a, b + 1):
            assigned[i] = name[0].upper() + name[1:] if name.islower() else name
    if not assigned:
        return [], None
    groups = [assigned.get(i, "") for i in range(1, max(assigned) + 1)]
    control = next((g for g in groups if re.match(r"(control|kontrol|ctrl|vehicle|untreated|wt|mock)", g, re.I)), None)
    return groups, control


def _projection(text: str, image: ImageInfo | None, assumptions: list[str]) -> dict[str, Any]:
    if re.search(r"\b(mip|max\w*[\s-]*(intensity\s*)?proj\w*|maksimum|maximum intensity)\b", text):
        return {"projection": "max"}
    if re.search(r"\b(sum\w*[\s-]*(slices|proj\w*)|toplam proj\w*)\b", text):
        return {"projection": "sum"}
    if re.search(r"\b((average|mean)[\s-]*proj\w*|ortalama proj\w*)\b", text):
        return {"projection": "mean"}
    z = _number(r"(\d+)\s*\.\s*(?:kesit|dilim)", text) or _number(r"\b(?:slice|z|kesit|dilim)\b\s*[=:#]?\s*(\d+)", text)
    if z:
        return {"projection": "slice", "z": int(z) - 1}
    if image and image.z_slices > 1:
        mid = image.z_slices // 2
        assumptions.append(f"No slice was named, so slice {mid + 1} of {image.z_slices} (the middle) is used.")
        return {"projection": "slice", "z": mid}
    return {}


def parse_rules(text: str, image: ImageInfo | None = None) -> Recipe:
    """Deterministic parser for English and Turkish requests."""
    t = _lower(text)
    turkish = bool(re.search(r"[çğışöü]|\b(ve|ile|kanal|say|hesapla|olsun|kullan)\b", t))
    assumptions: list[str] = []
    say = (lambda en, tr: tr) if turkish else (lambda en, tr: en)

    if _COLOC.search(t):
        named = _channels(t, image)
        if len(named) < 2:
            n = len(image.channels) if image else 2
            rest = [c for c in (range(1, n) if n > 2 else range(n)) if c not in named]
            named = (named + rest)[:2]
            assumptions.append(f"Channels {named[0] + 1} and {named[-1] + 1} are compared, because the request did not name two.")
        if len(set(named[:2])) < 2:
            return Recipe(understood=False, message=say("Colocalization needs an image with at least two channels.", "Kolokalizasyon için en az iki kanallı bir görüntü gerekir."))
        params = ColocalizationParams(channel_a=named[0], channel_b=named[1], **_projection(t, image, assumptions))
        radius = _number(r"(?:rolling ball|background|arka ?plan|radius|yarıçap\w*)\D{0,20}(\d+(?:[.,]\d+)?)", t)
        if radius:
            params.subtract_radius = radius
        return Recipe(understood=True, kind="colocalization", colocalization=params, assumptions=assumptions, message=say("Compare two channels with Pearson, Manders and Costes' threshold.", "İki kanal Pearson, Manders ve Costes eşiğiyle karşılaştırılacak."))

    if _WB.search(t) or any(k in t for k in _LOADING):
        wb = WesternBlotParams()
        if re.search(r"rolling[\s-]?ball|yuvarlanan top", t):
            wb.method = "rolling_ball"
            wb.rolling_radius = _number(r"(?:rolling[\s-]?ball|radius|yarıçap\w*)\D{0,20}(\d+(?:[.,]\d+)?)", t) or 50.0
        elif re.search(r"local[\s-]?(edge|background)|yerel (kenar|arka)", t):
            wb.method = "local_edge"
        else:
            assumptions.append("Bands are integrated the way ImageJ's Gel Analyzer does it, because no method was named.")
        n = _number(r"(\d+)\s*(?:lanes|şerit|serit)", t)
        if n:
            wb.expected_lanes = int(n)
        if re.search(r"dark bands|black bands|koyu bant|siyah bant|light background|white background|beyaz (arka|zemin)", t):
            wb.dark_background = False
        elif re.search(r"bright bands|white bands|parlak bant|dark background|(koyu|siyah) (arka|zemin)", t):
            wb.dark_background = True
        reference = next((v for k, v in _LOADING.items() if k in t), None)
        if reference:
            wb.reference_band = reference
            wb.band_names = ["Target", reference]
            assumptions.append(f"{reference} is taken to be the lower of two band rows. Rename the rows if it is not.")
        wb.lane_groups, wb.control_group = _lane_groups(text)
        if not wb.control_group and wb.lane_groups:
            wb.control_group = next(g for g in wb.lane_groups if g)
            assumptions.append(f"{wb.control_group} is used as the control group.")
        return Recipe(understood=True, kind="western_blot", western_blot=wb, assumptions=assumptions, message=say("Find lanes and bands, integrate them and compare groups.", "Şerit ve bantlar bulunacak, yoğunlukları hesaplanıp gruplar karşılaştırılacak."))

    if _IF.search(t):
        p = ImmunofluorescenceParams(**_projection(t, image, assumptions))
        named = _channels(t, image)
        nuclear = next((c.index for c in image.channels if re.search(r"dapi|hoechst|405", c.name, re.I)), 0) if image else 0
        p.nuclear_channel = nuclear
        others = [c for c in named if c != nuclear]
        if others:
            p.measure_channels = sorted({nuclear, *others})
        seg = p.segmentation
        method = next((v for k, v in _THRESHOLDS.items() if re.search(rf"\b{k}\b", t)), None)
        if method:
            seg.method = method  # type: ignore[assignment]
        else:
            assumptions.append("Otsu's threshold is used to find nuclei, because no method was named.")
        if re.search(r"\b(no|without|disable)\s+watershed|watershed\s*(off|kapalı|olmasın|yapma)", t):
            seg.use_watershed = False
        if re.search(r"cellpose", t):
            seg.engine = "cellpose"
        if re.search(r"16[\s-]?bit hist|full hist|tam hist", t):
            seg.histogram = "full"
        size = (
            _number(r"(?:min\w*\s*(?:size|area|alan\w*|boyut\w*)?|larger than|bigger than|at least|en az)\D{0,12}(\d+)\s*(?:px|pixels?|piksel)", t)
            or _number(r"(?:under|below|smaller than|less than|fewer than)\s*(\d+)\s*(?:px|pixels?)", t)
            or _number(r"(\d+)\s*(?:px|piksel)\w*(?:\s*'?[dt][ea]n)?\s*(?:küçük|az)", t)
        )
        if size:
            seg.min_area_px = max(int(size), 1)
        if re.search(r"exclude[^.]*edges?|on edges?|kenar\w*[^.]*(hariç|çıkar|dahil etme)", t):
            seg.exclude_edges = True
        radius = _number(r"(?:rolling ball|background radius|arka ?plan yarıçap\w*)\D{0,12}(\d+(?:[.,]\d+)?)", t)
        if radius:
            seg.background_radius = radius
        ring = _number(r"(?:expand|cytoplasm|sitoplazma|genişlet\w*)\D{0,20}(\d+)", t)
        if ring:
            p.cell_expansion_px = ring
        if re.search(r"positiv|pozitif", t):
            targets = others or [c.index for c in image.channels if c.index != nuclear] if image else others or [1]
            cutoff = _number(r"(?:threshold|cutoff|cut-off|above|over|eşik\w*|üzeri\w*)\D{0,12}(\d{2,}(?:[.,]\d+)?)", t)
            p.positivity = [PositivityRule(channel=c, threshold=cutoff) for c in targets]
            if cutoff is None:
                assumptions.append("The cutoff between positive and negative cells is found automatically from the cells themselves.")
        return Recipe(understood=True, kind="immunofluorescence", immunofluorescence=p, assumptions=assumptions, message=say("Find nuclei, then measure every cell on the raw pixels.", "Çekirdekler bulunacak, ardından her hücre ham pikseller üzerinde ölçülecek."))

    return Recipe(
        understood=False,
        message=say(
            "I can set up western blot, cell counting and intensity, or colocalization analyses. Try “count nuclei in DAPI and measure CTCF in the green channel”.",
            "Western blot, hücre sayımı/yoğunluk ve kolokalizasyon analizleri kurabilirim. Örnek: “DAPI kanalında çekirdekleri say, yeşil kanalda CTCF ölç”.",
        ),
    )


# --------------------------------------------------------------------------- language models

_SYSTEM = """You configure a scientific image analysis program. Turn the user's request into a recipe: a set of \
parameters for one of its analyses. The program shows the recipe to the user, and runs it only after they approve.

You cannot see the image, and you must never state, estimate or guess a measurement, count, intensity or result. If the \
user asks for a number, set up the analysis that will produce it.

Rules:
- Fill in exactly one of western_blot, immunofluorescence or colocalization, matching kind. Leave the others null.
- Channel and slice indices are zero-based; people count from one.
- Leave a parameter at its default unless the request implies otherwise. List every choice you made for the user in assumptions.
- Leave lanes and bands empty; the program detects them.
- If the request is not something these analyses can do, set understood to false, kind to null, and say in message what is possible.
- Write message and assumptions in the language of the request."""


def _context(image: ImageInfo | None) -> str:
    """Metadata only. The file name is left out because it can identify patients or unpublished work."""
    if image is None:
        return "No image is open."
    return json.dumps({
        "channels": [{"index": c.index, "name": c.name, "display_color": c.color} for c in image.channels],
        "z_slices": image.z_slices, "time_points": image.time_points, "width": image.width, "height": image.height,
        "bit_depth": image.bit_depth, "pixel_size_um": image.pixel_size_um,
    })


def _prompt(text: str, image: ImageInfo | None) -> str:
    return f"<image_metadata>\n{_context(image)}\n</image_metadata>\n\n<request>\n{text}\n</request>"


def _ask_anthropic(text: str, image: ImageInfo | None, model: str, api_key: str | None) -> str:
    import anthropic

    client = anthropic.Anthropic(api_key=api_key, timeout=90.0) if api_key else anthropic.Anthropic(timeout=90.0)
    try:
        response = client.beta.messages.create(
            model=model, max_tokens=16000, system=_SYSTEM, messages=[{"role": "user", "content": _prompt(text, image)}],
            output_config={"effort": "low", "format": {"type": "json_schema", "schema": anthropic.transform_schema(Recipe)}},
            betas=["server-side-fallback-2026-07-01"], fallbacks="default",
        )
    except anthropic.AuthenticationError as err:
        raise AssistantError("Anthropic rejected the credentials. Check the API key.") from err
    except anthropic.PermissionDeniedError as err:
        raise AssistantError("This Anthropic key has no access to the selected model.") from err
    except anthropic.NotFoundError as err:
        raise AssistantError(f"Anthropic does not know the model {model!r}.") from err
    except anthropic.RateLimitError as err:
        raise AssistantError("Anthropic's rate limit was reached. Try again in a minute.") from err
    except anthropic.APIStatusError as err:
        raise AssistantError(f"Anthropic returned an error ({err.status_code}).") from err
    except anthropic.APIConnectionError as err:
        raise AssistantError("Anthropic could not be reached. Check the internet connection.") from err
    if response.stop_reason != "end_turn":
        raise AssistantError(f"The model did not finish its answer ({response.stop_reason}).")
    return next((b.text for b in reversed(response.content) if b.type == "text"), "")


def _post(url: str, body: dict[str, Any], headers: dict[str, str], label: str) -> dict[str, Any]:
    import httpx2

    try:
        r = httpx2.post(url, json=body, headers=headers, timeout=120.0)
    except httpx2.HTTPError as err:
        raise AssistantError(f"{label} could not be reached.") from err
    if r.status_code == 401:
        raise AssistantError(f"{label} rejected the credentials. Check the API key.")
    if r.status_code == 404:
        raise AssistantError(f"{label} does not have the model {body.get('model')!r}.")
    if r.status_code >= 400:
        raise AssistantError(f"{label} returned an error ({r.status_code}).")
    return r.json()


def _chat(text: str, image: ImageInfo | None) -> list[dict[str, str]]:
    return [{"role": "system", "content": _SYSTEM}, {"role": "user", "content": _prompt(text, image)}]


def _ask_openai(text: str, image: ImageInfo | None, model: str, api_key: str | None) -> str:
    key = api_key or os.environ.get("OPENAI_API_KEY")
    if not key:
        raise AssistantError("OpenAI needs an API key.")
    data = _post(f"{OPENAI_URL}/chat/completions", {
        "model": model, "messages": _chat(text, image),
        "response_format": {"type": "json_schema", "json_schema": {"name": "recipe", "schema": Recipe.model_json_schema()}},
    }, {"Authorization": f"Bearer {key}"}, "OpenAI")
    return data["choices"][0]["message"].get("content") or ""


def _ask_ollama(text: str, image: ImageInfo | None, model: str, api_key: str | None) -> str:
    data = _post(f"{OLLAMA_URL}/api/chat", {"model": model, "messages": _chat(text, image), "format": Recipe.model_json_schema(), "stream": False}, {}, "Ollama")
    return data["message"]["content"]


_PROVIDERS = {"anthropic": (_ask_anthropic, ANTHROPIC_MODEL), "openai": (_ask_openai, OPENAI_MODEL), "ollama": (_ask_ollama, OLLAMA_MODEL)}


# --------------------------------------------------------------------------- validation and public entry


def check_recipe(recipe: Recipe, image: ImageInfo | None) -> Recipe:
    """Keeps only the block that matches ``kind`` and rejects indices the image does not have."""
    if not recipe.understood or recipe.kind is None:
        return Recipe(understood=False, message=recipe.message or "The request could not be turned into an analysis.")
    block = getattr(recipe, recipe.kind)
    if block is None:
        raise ValueError(f"The recipe says {recipe.kind} but has no parameters for it.")
    clean = Recipe(understood=True, kind=recipe.kind, assumptions=recipe.assumptions, message=recipe.message)
    setattr(clean, recipe.kind, block)
    if image is None:
        return clean
    n = len(image.channels)
    used = {
        "western_blot": lambda: [block.channel],
        "immunofluorescence": lambda: [block.nuclear_channel, *(block.measure_channels or []), *(r.channel for r in block.positivity)],
        "colocalization": lambda: [block.channel_a, block.channel_b],
    }[recipe.kind]()
    if bad := [c + 1 for c in used if not 0 <= c < n]:
        raise ValueError(f"The recipe refers to channel {bad[0]}, but the image has {n}.")
    if recipe.kind == "colocalization" and block.channel_a == block.channel_b:
        raise ValueError("The recipe compares a channel with itself.")
    if recipe.kind != "western_blot" and not 0 <= block.z < image.z_slices:
        raise ValueError(f"The recipe refers to slice {block.z + 1}, but the image has {image.z_slices}.")
    return clean


def describe(recipe: Recipe, image: ImageInfo | None) -> list[str]:
    """Plain-language steps, written from the validated parameters rather than by the model."""
    if not recipe.understood or recipe.kind is None:
        return []

    def ch(i: int) -> str:
        return image.channels[i].name if image and i < len(image.channels) else f"channel {i + 1}"

    def plane(p: Any) -> str:
        names = {"max": "maximum intensity projection", "sum": "sum projection", "mean": "average projection"}
        return "the " + names[p.projection] if p.projection in names else f"slice {p.z + 1}"

    if recipe.kind == "western_blot":
        p = recipe.western_blot
        assert p is not None
        how = {
            "gel_analyzer": "Integrate each band above a valley-to-valley baseline (ImageJ Gel Analyzer).",
            "rolling_ball": f"Subtract a rolling-ball background (radius {p.rolling_radius:g} px) and sum each band.",
            "local_edge": "Subtract the median just outside each band and sum the band.",
        }[p.method]
        steps = [f"Detect {p.expected_lanes or 'all'} lanes and their bands.", how]
        if p.reference_band:
            steps.append(f"Divide every band by {p.reference_band} in the same lane.")
        steps.append(f"Express values as fold change over {p.control_group or 'the first lane'}.")
        return steps
    if recipe.kind == "colocalization":
        c = recipe.colocalization
        assert c is not None
        steps = [f"Take {ch(c.channel_a)} and {ch(c.channel_b)} from {plane(c)}."]
        if c.subtract_radius:
            steps.append(f"Subtract a rolling-ball background (radius {c.subtract_radius:g} px).")
        return [*steps, "Compute Pearson's r and Manders' M1 and M2.", "Find Costes' automatic thresholds and compute tM1 and tM2."]
    f = recipe.immunofluorescence
    assert f is not None
    s = f.segmentation
    steps = [f"Use {ch(f.nuclear_channel)} from {plane(f)} to find nuclei."]
    if s.background_radius:
        steps.append(f"Flatten the background for segmentation only (rolling ball, {s.background_radius:g} px).")
    if s.engine == "cellpose":
        steps.append("Segment with Cellpose.")
    else:
        how = f"at {s.manual_threshold:g}" if s.manual_threshold is not None else f"with the {s.method} method" if s.method != "Default" else "with ImageJ's default method"
        steps.append(f"Threshold {how}{', then split touching nuclei by watershed' if s.use_watershed else ''}.")
    steps.append(f"Discard objects under {s.min_area_px} px{' and those touching the image edge' if s.exclude_edges else ''}.")
    if f.cell_expansion_px:
        steps.append(f"Grow each nucleus by {f.cell_expansion_px:g} px to include cytoplasm.")
    names = ", ".join(ch(c) for c in f.measure_channels) if f.measure_channels else "every channel"
    steps.append(f"Measure area, mean, IntDen, RawIntDen and CTCF in {names}, on raw pixels.")
    for r in f.positivity:
        steps.append(f"Call a cell {ch(r.channel)}-positive when its mean is {f'at least {r.threshold:g}' if r.threshold is not None else 'above an automatic cutoff'}.")
    return steps


def interpret(text: str, image: ImageInfo | None = None, provider: str = "rules", model: str | None = None, api_key: str | None = None) -> AiResponse:
    """Always returns a validated recipe. If a model fails, the rule parser takes over and says so."""
    warnings: list[str] = []
    used, used_model = "rules", None
    recipe: Recipe | None = None
    if provider != "rules":
        ask, default_model = _PROVIDERS[provider]
        chosen = model or default_model
        try:
            recipe = check_recipe(Recipe.model_validate_json(ask(text, image, chosen, api_key)), image)
            used, used_model = provider, chosen
        except AssistantError as err:
            warnings.append(f"{err} The built-in parser was used instead.")
        except (ValidationError, ValueError, KeyError) as err:
            reason = "its answer did not match the recipe format" if isinstance(err, ValidationError) else str(err)
            warnings.append(f"The model's recipe was rejected: {reason} The built-in parser was used instead.")
    if recipe is None:
        recipe = check_recipe(parse_rules(text, image), image)
    return AiResponse(recipe=recipe, steps=describe(recipe, image), provider=used, model=used_model, warnings=warnings)  # type: ignore[arg-type]


def providers() -> list[AiProviderInfo]:
    models: list[str] = []
    try:
        import httpx2

        models = [m["name"] for m in httpx2.get(f"{OLLAMA_URL}/api/tags", timeout=0.6).json().get("models", [])]
        ollama = "Running on this computer." if models else "Running, but no model is installed. Try: ollama pull llama3.1"
    except Exception:
        ollama = "Not running. Start Ollama to keep requests on this computer."
    has_anthropic = bool(os.environ.get("ANTHROPIC_API_KEY") or os.environ.get("ANTHROPIC_AUTH_TOKEN"))
    has_openai = bool(os.environ.get("OPENAI_API_KEY"))
    return [
        AiProviderInfo(id="rules", label="Built-in", ready=True, detail="Works offline. Understands common requests in English and Turkish.", models=[]),
        AiProviderInfo(id="ollama", label="Ollama", ready=bool(models), detail=ollama, models=models),
        AiProviderInfo(id="anthropic", label="Claude", ready=has_anthropic, detail="Key found in the environment." if has_anthropic else "Needs an API key.", models=[ANTHROPIC_MODEL]),
        AiProviderInfo(id="openai", label="OpenAI", ready=has_openai, detail="Key found in the environment." if has_openai else "Needs an API key.", models=[OPENAI_MODEL]),
    ]
