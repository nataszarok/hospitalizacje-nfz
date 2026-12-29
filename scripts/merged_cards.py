"""Hospital cards that join several providers of one entity (NIP): scripts/karty_polaczone.csv.

A provider is a pair OW NFZ + NIP and normally has its own card. Some small entities work in two voivodeships as one hospital
(e.g. MSWiA Koszalin with a branch in Słupsk): the branch (KLUCZ_CZESCI) is shown on the card of the main provider (KLUCZ_KARTY).
Data files keep both providers separately; the card sums them (src/lib/mergedCards.ts), except the RPWDL register, which is
joined here because it lists some cells under both providers (scripts/rpwdl_records.py).
"""
from __future__ import annotations

import csv
from pathlib import Path

MERGED_CARDS = Path(__file__).resolve().parent / "karty_polaczone.csv"


def merged_cards() -> dict[str, str]:
    """„OW|NIP” of a branch → „OW|NIP” of its card. Both must belong to one NIP and a card cannot be a branch itself."""
    with MERGED_CARDS.open(encoding="utf-8") as handle:
        merged = {row["KLUCZ_CZESCI"].strip(): row["KLUCZ_KARTY"].strip() for row in csv.DictReader(handle)}
    for part, card in merged.items():
        if part == card or card in merged or part.split("|")[1] != card.split("|")[1]:
            raise SystemExit(f"karty_polaczone.csv: błędna para {part} → {card}")
    return merged
