from __future__ import annotations

import generate_demo_data
import generate_fiji_macros


def test_committed_images_match_the_generator(monkeypatch) -> None:
    monkeypatch.setattr("sys.argv", ["generate_demo_data.py", "--check"])
    assert generate_demo_data.main() == 0


def test_committed_macros_match_the_generator(monkeypatch, tmp_path) -> None:
    monkeypatch.setattr(generate_fiji_macros, "MACROS", tmp_path)
    generate_fiji_macros.main()
    made = {p.name: p.read_text() for p in tmp_path.glob("*.ijm")}
    assert len(made) == 9
    assert made == {p.name: p.read_text() for p in (generate_fiji_macros.HERE / "macros").glob("*.ijm")}
