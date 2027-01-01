"""Build a full RPWDL registry layer beside the model-oriented facility profile.

Every active place of a provider (wards, clinics, other cells) grouped by address. Used only by build_rpwdl_profiles.py:
it gets the filtered active frames and returns registry_facilities, registry_aggregate and registry_unassigned_cells.
Fields of the model (facilities[], aggregate) are not changed here.
"""
from __future__ import annotations

from collections import Counter, defaultdict
from hashlib import sha1
from typing import Any, Iterable
import math
import pandas as pd


LONG_TERM_VIII = {
    '5160','5161','5162','5163',  # pielęgnacyjno-opiekuńcze
    '5170','5171','5172','5173',  # opiekuńczo-lecznicze
}
HOSPICE_PALLIATIVE_VIII = {'5180','5181','5182'}
LONG_TERM_DAY_VIII = {'5260','5272'}
HOME_CARE_VIII = {'5360'}
SPA_HOSPITAL_VIII = {'6100','6101','6300'}
SPA_SANATORIUM_VIII = {'6500','6501','6700'}


def _good(v: Any) -> bool:
    if v is None:
        return False
    try:
        if pd.isna(v):
            return False
    except Exception:
        pass
    return str(v).strip() not in ('', 'nan', 'NULL', 'None')


def _text(v: Any) -> str | None:
    return str(v).strip() if _good(v) else None


def _int(v: Any) -> int:
    try:
        if v is None or (isinstance(v, float) and math.isnan(v)):
            return 0
        return int(float(v))
    except Exception:
        return 0


def _addr_obj(r: Any) -> dict[str, str | None]:
    def v(c: str) -> str | None:
        try:
            x = r.get(c)
        except Exception:
            x = None
        return _text(x)
    return {
        'city': v('Miejscowość'),
        'street': v('Ulica'),
        'building': v('Budynek'),
        'postal_code': v('Kod pocztowy') or v('Kodpocztowy'),
        'teryt': v('Teryt'),
        'simc': v('Kod SIMC'),
        'street_code': v('Kod ulicy'),
    }


def _address_score(a: dict[str, Any]) -> tuple[int, int, int]:
    return (
        1 if a.get('city') else 0,
        1 if a.get('street') else 0,
        1 if a.get('building') else 0,
    )


def _category(viii: str, name: str | None, non_core_viii: dict[str, str] | None = None) -> str:
    """Information-only category. Raw VIII is always retained and is authoritative."""
    code = str(viii or '')
    n = (name or '').lower()
    non_core_viii = non_core_viii or {}

    if code in LONG_TERM_VIII:
        return 'long_term_care'
    if code in HOSPICE_PALLIATIVE_VIII:
        return 'hospice_palliative'
    if code in LONG_TERM_DAY_VIII:
        return 'long_term_day_care'
    if code in HOME_CARE_VIII:
        return 'home_care'
    if code in SPA_HOSPITAL_VIII:
        return 'spa_hospital_or_rehabilitation'
    if code in SPA_SANATORIUM_VIII:
        return 'spa_sanatorium_or_rehabilitation'
    if code in non_core_viii:
        return str(non_core_viii[code])
    if code.startswith('1'):
        return 'outpatient_1xxx'
    if code.startswith('4'):
        return 'hospital_4xxx'
    if code.startswith('5'):
        return 'other_5xxx'
    if code.startswith('6'):
        return 'other_6xxx'
    if 'opiekuńczo' in n or 'opiekunczo' in n or 'pielęgnacyjno' in n or 'pielegnacyjno' in n:
        return 'long_term_care'
    if 'hospic' in n or 'paliatyw' in n:
        return 'hospice_palliative'
    if 'rehabilit' in n:
        return 'rehabilitation'
    return 'other'


def _service_rows(cid: str, svc_by_cell: dict[str, Iterable[tuple[Any, Any, Any, Any]]]) -> list[dict[str, str | None]]:
    out = []
    seen = set()
    for IX, fun, X, fld in svc_by_cell.get(str(cid), ()):
        row = {
            'ix': _text(IX),
            'function': _text(fun),
            'x': _text(X),
            'field': _text(fld),
        }
        key = tuple(row.values())
        if key in seen:
            continue
        seen.add(key)
        out.append(row)
    out.sort(key=lambda r: (r.get('x') or '', r.get('ix') or '', r.get('field') or ''))
    return out


def _model_assignment_map(model_facilities: list[dict[str, Any]]) -> dict[str, dict[str, str]]:
    out: dict[str, dict[str, str]] = {}
    role_keys = (
        ('hospital_cell_ids', 'hospital'),
        ('outpatient_cell_ids', 'outpatient'),
        ('support_cell_ids', 'support'),
    )
    for f in model_facilities or []:
        fid = str(f.get('facility_id') or '')
        src = f.get('source') or {}
        for key, role in role_keys:
            for cid in src.get(key, []) or []:
                out[str(cid)] = {'facility_id': fid, 'role': role}
    return out


def _select_registry_cells(
    all_zoz: pd.DataFrame,
    cells_by_zoz: dict[str, pd.DataFrame],
    woj: str | None,
    source_city_key: str,
    geography_mode: str,
) -> tuple[list[dict[str, Any]], pd.DataFrame]:
    """Select all active RPWDL ZOZ/cells belonging to this NIP+OW record.

    Unlike the model path, this does NOT restrict to Rodzaj działalności == 1
    and does NOT restrict to VIII 4xxx. Geography still partitions multi-OW NIPs.
    """
    selected_zoz: list[dict[str, Any]] = []
    parts: list[pd.DataFrame] = []

    for _, zr in all_zoz.iterrows():
        zid = str(zr.get('ID ZOZ'))
        q = cells_by_zoz.get(zid)
        q = q.copy() if q is not None else pd.DataFrame()
        include = False
        local = q.iloc[:0].copy() if len(q) else q

        if geography_mode == 'source_city_fallback':
            if len(q) and 'city_key' in q:
                local = q[q['city_key'].eq(source_city_key)].copy()
            if len(local):
                include = True
            elif source_city_key and str(zr.get('city_key') or '') == source_city_key:
                include = True
                local = q
        else:
            if woj and len(q) and 'woj' in q:
                local = q[q['woj'].eq(woj)].copy()
            if len(local):
                include = True
            elif woj and str(zr.get('Teryt') or '').startswith(woj):
                include = True
                # If cell geography is unavailable/inconsistent but the ZOZ itself is local,
                # retain its active cells instead of silently discarding the whole ZOZ.
                local = q
            elif not woj:
                include = True
                local = q

        if not include:
            continue

        selected_zoz.append({
            'zoz_id': zid,
            'activity_type': _text(zr.get('Rodzaj działalności')),
            'name': _text(zr.get('Nazwa')),
            'address': _addr_obj(zr),
        })
        if len(local):
            local = local.copy()
            local['_registry_zoz_id'] = zid
            local['_registry_activity_type'] = _text(zr.get('Rodzaj działalności'))
            local['_registry_zoz_name'] = _text(zr.get('Nazwa'))
            parts.append(local)

    cells = pd.concat(parts, ignore_index=True) if parts else pd.DataFrame()
    if len(cells) and 'ID Komórki' in cells:
        cells = cells.drop_duplicates(['ID ZOZ', 'ID Jednostki', 'ID Komórki'])
    return selected_zoz, cells


def build_registry_layer(
    *,
    target: dict[str, Any],
    all_zoz: pd.DataFrame,
    cells_by_zoz: dict[str, pd.DataFrame],
    units_by_id: dict[str, Any],
    svc_by_cell: dict[str, Iterable[tuple[Any, Any, Any, Any]]],
    caps: list[str],
    model_facilities: list[dict[str, Any]],
    woj: str | None,
    source_city_key: str,
    geography_mode: str,
    non_core_viii: dict[str, str] | None = None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any], list[dict[str, Any]]]:
    """Return full physical registry facilities + aggregate + unassigned cells.

    The function never mutates model_facilities and never feeds values back into
    the similarity/model pipeline.
    """
    zoz_rows, cells = _select_registry_cells(
        all_zoz=all_zoz,
        cells_by_zoz=cells_by_zoz,
        woj=woj,
        source_city_key=source_city_key,
        geography_mode=geography_mode,
    )

    assignments = _model_assignment_map(model_facilities)
    zoz_meta = {str(x['zoz_id']): x for x in zoz_rows}
    groups: dict[str, list[dict[str, Any]]] = defaultdict(list)
    unassigned: list[dict[str, Any]] = []

    if len(cells):
        for _, cr in cells.iterrows():
            cid = str(cr.get('ID Komórki'))
            zid = str(cr.get('ID ZOZ'))
            uid = '' if not _good(cr.get('ID Jednostki')) else str(cr.get('ID Jednostki'))
            ur = units_by_id.get(uid) if uid else None
            zm = zoz_meta.get(zid, {})

            site_key = _text(cr.get('site_key'))
            address_source = 'cell'
            address_row: Any = cr
            if not site_key and ur is not None:
                site_key = _text(ur.get('site_key'))
                if site_key:
                    address_source = 'unit'; address_row = ur
            if not site_key:
                # all_zoz metadata only stores serialized address, not the source row.
                za = zm.get('address') or {}
                city = za.get('city'); street = za.get('street'); building = za.get('building')
                if city and building:
                    site_key = f"zoz:{zid}|{city}|{street or ''}|{building}"
                    address_source = 'zoz'
                    address_row = za

            viii = str(cr.get('viii') or cr.get('kodResortVIII') or '')
            name = _text(cr.get('Nazwa komórki'))
            cat = _category(viii, name, non_core_viii)
            capacity = {col: _int(cr.get(col)) for col in caps if _int(cr.get(col)) != 0}
            services = _service_rows(cid, svc_by_cell)
            ma = assignments.get(cid)

            cell_obj = {
                'cell_id': cid,
                'zoz_id': zid,
                'zoz_activity_type': _text(cr.get('_registry_activity_type')),
                'zoz_name': _text(cr.get('_registry_zoz_name')),
                'unit_id': uid or None,
                'unit_name': _text(ur.get('Nazwa')) if ur is not None else None,
                'name': name,
                'specialty': _text(cr.get('Specjalność komórki')),
                'viii': viii or None,
                'viii_prefix': viii[:1] if viii else None,
                'category': cat,
                'address': _addr_obj(cr),
                'capacity': capacity,
                'services': services,
                'model_facility_assignment': ({**ma, 'assigned': True} if ma else {
                    'facility_id': None,
                    'role': None,
                    'assigned': False,
                    'reason': 'not assigned by current model-oriented physical-facility logic',
                }),
            }

            if not site_key:
                unassigned.append(cell_obj)
                continue
            groups[site_key].append({
                'cell': cell_obj,
                'address': _addr_obj(address_row) if not isinstance(address_row, dict) or 'Miejscowość' in address_row else address_row,
                'address_source': address_source,
            })

    facilities = []
    for site_key, members in groups.items():
        cells_here = [m['cell'] for m in members]
        addresses = []
        seen_addr = set()
        for m in members:
            a = m['address'] or {}
            key = tuple((k, a.get(k)) for k in ('city','street','building','postal_code','teryt','simc','street_code'))
            if key not in seen_addr:
                seen_addr.add(key); addresses.append(a)
        addresses.sort(key=lambda a: _address_score(a), reverse=True)
        primary_address = addresses[0] if addresses else {}

        zoz_ids = sorted({str(c['zoz_id']) for c in cells_here if c.get('zoz_id')})
        unit_ids = sorted({str(c['unit_id']) for c in cells_here if c.get('unit_id')})
        activity_types = sorted({str(c['zoz_activity_type']) for c in cells_here if c.get('zoz_activity_type')})
        categories = Counter(c['category'] for c in cells_here)
        viii_codes = Counter(str(c['viii']) for c in cells_here if c.get('viii'))
        model_ids = sorted({str(c['model_facility_assignment']['facility_id']) for c in cells_here if c['model_facility_assignment'].get('facility_id')})

        cap_total = {col: 0 for col in caps}
        for cobj in cells_here:
            for col, val in cobj.get('capacity', {}).items():
                cap_total[col] = cap_total.get(col, 0) + _int(val)
        cap_total = {k: v for k, v in cap_total.items() if v != 0}

        x_codes = sorted({svc['x'] for cobj in cells_here for svc in cobj.get('services', []) if svc.get('x')})
        ix_codes = sorted({svc['ix'] for cobj in cells_here for svc in cobj.get('services', []) if svc.get('ix')})
        fields = sorted({svc['field'] for cobj in cells_here for svc in cobj.get('services', []) if svc.get('field')})
        unit_summary = []
        for uid in unit_ids:
            unit_cells = [c for c in cells_here if str(c.get('unit_id') or '') == uid]
            unit_summary.append({
                'unit_id': uid,
                'name': next((c.get('unit_name') for c in unit_cells if c.get('unit_name')), None),
                'zoz_ids': sorted({str(c.get('zoz_id')) for c in unit_cells if c.get('zoz_id')}),
                'cell_count': len(unit_cells),
            })

        rid = f"{target.get('nip')}-{str(target.get('oz_nfz')).zfill(2)}-r-{sha1(site_key.encode('utf8')).hexdigest()[:8]}"
        facilities.append({
            'registry_facility_id': rid,
            'site_key': site_key,
            'primary_address': primary_address,
            'addresses': addresses,
            'zoz_ids': zoz_ids,
            'activity_types': activity_types,
            'unit_ids': unit_ids,
            'units': unit_summary,
            'model_facility_ids': model_ids,
            'cell_count': len(cells_here),
            'capacity': cap_total,
            'category_counts': dict(sorted(categories.items())),
            'viii_counts': dict(sorted(viii_codes.items())),
            'x_codes': x_codes,
            'ix_codes': ix_codes,
            'medical_fields': fields,
            'cells': sorted(cells_here, key=lambda c: (c.get('category') or '', c.get('viii') or '', c.get('name') or '', c.get('cell_id') or '')),
        })

    facilities.sort(key=lambda f: (
        str((f.get('primary_address') or {}).get('city') or ''),
        str((f.get('primary_address') or {}).get('street') or ''),
        str((f.get('primary_address') or {}).get('building') or ''),
        str(f.get('site_key') or ''),
    ))

    all_cells = [c for f in facilities for c in f['cells']] + list(unassigned)
    category_counts = Counter(c['category'] for c in all_cells)
    activity_type_counts = Counter(str(c['zoz_activity_type']) for c in all_cells if c.get('zoz_activity_type'))
    prefix_counts = Counter(str(c['viii_prefix']) for c in all_cells if c.get('viii_prefix'))

    def beds_for(category: str) -> int:
        return sum(_int(c.get('capacity', {}).get('Liczba łóżek ogółem')) for c in all_cells if c.get('category') == category)

    aggregate_capacity = {col: 0 for col in caps}
    for cobj in all_cells:
        for col, val in cobj.get('capacity', {}).items():
            aggregate_capacity[col] = aggregate_capacity.get(col, 0) + _int(val)
    aggregate_capacity = {k: v for k, v in aggregate_capacity.items() if v != 0}

    aggregate = {
        'registry_facility_count': len(facilities),
        'zoz_count': len(zoz_rows),
        'unit_count': len({c['unit_id'] for c in all_cells if c.get('unit_id')}),
        'cell_count': len(all_cells),
        'unassigned_cell_count': len(unassigned),
        'cells_with_model_assignment': sum(1 for c in all_cells if c['model_facility_assignment'].get('assigned')),
        'cells_without_model_assignment': sum(1 for c in all_cells if not c['model_facility_assignment'].get('assigned')),
        'capacity': aggregate_capacity,
        'category_counts': dict(sorted(category_counts.items())),
        'category_beds': {
            cat: beds_for(cat)
            for cat in sorted(category_counts)
            if beds_for(cat) != 0
        },
        'activity_type_cell_counts': dict(sorted(activity_type_counts.items())),
        'viii_prefix_counts': dict(sorted(prefix_counts.items())),
        'cities': sorted({str((f.get('primary_address') or {}).get('city')) for f in facilities if (f.get('primary_address') or {}).get('city')}),
    }
    zoz_rows = sorted(zoz_rows, key=lambda z: (z.get('activity_type') or '', z.get('name') or '', z.get('zoz_id') or ''))
    unassigned = sorted(unassigned, key=lambda c: (c.get('zoz_id') or '', c.get('unit_id') or '', c.get('cell_id') or ''))
    return zoz_rows, facilities, aggregate, unassigned
