"""pipeline_k.py 도움 함수 점검.

실행: python -m pytest analysis/tests   (metroverse 폴더에서)
"""
import sys
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import pipeline_k as pk  # noqa: E402


def test_match_agreement_ignores_label_numbers():
    a = np.array([0, 0, 1, 1, 2, 2])
    b = np.array([5, 5, 3, 3, 4, 4])          # 같은 묶음, 번호만 다름
    share, pair = pk.match_agreement(a, b)
    assert share == pytest.approx(1.0)
    assert pair == {0: 5, 1: 3, 2: 4}


def test_match_agreement_counts_mismatch():
    a = np.array([0, 0, 0, 1, 1, 1])
    b = np.array([0, 0, 1, 1, 1, 1])          # 한 개만 다른 쪽으로
    share, _ = pk.match_agreement(a, b)
    assert share == pytest.approx(5 / 6)
