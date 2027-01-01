#!/usr/bin/env python3
"""RPWDL profiles of all providers from the raw register: the first step of every RPWDL file in the app.

  data/rpwdl/*.csv (export of the register; its date is in Info.txt)
    -> this script -> data/rpwdl_profiles.json.gz (not in the repository)
      -> build_rpwdl_summary_profiles.py, build_hospital_structure.py (both read it with rpwdl_records.load_source)

Providers: pairs OW NFZ + NIP of the newest year in public/data/hospitalizations/.

Corrections: scripts/rpwdl_uzupelnienie.csv.
  STAN_NA  the register closed the provider's establishments before the export. Its record is built by the same code, but for
           this day (register_date in the record).
  NOTKA    text for the hospital card (register_note), e.g. another operator took the hospital over. Works without STAN_NA.
The script stops when a record has buildings from another voivodeship (geography_mode = source_city_fallback).

facilities[] describe physical hospitals for the comparison of hospitals (peer pairs); registry_* (rpwdl_registry.py) list every
active place. Without data/rpwdl/ the script leaves the existing files.
"""
from __future__ import annotations

import argparse
import csv
import gzip
import json
import re
import unicodedata
from collections import defaultdict
from pathlib import Path
from typing import Any

import pandas as pd

from rpwdl_registry import build_registry_layer

ROOT = Path(__file__).resolve().parents[1]
REGISTER = ROOT / "data" / "rpwdl"
HOSPITALIZATIONS = ROOT / "public" / "data" / "hospitalizations"
SUPPLEMENT = Path(__file__).resolve().parent / "rpwdl_uzupelnienie.csv"
OUT = ROOT / "data" / "rpwdl_profiles.json.gz"
TABLES = ("podmioty", "zaklady", "jednostki", "komorki", "swiadczenia")

OW_TO_TERYT={'01':'02','02':'04','03':'06','04':'08','05':'10','06':'12','07':'14','08':'16','09':'18','10':'20','11':'22','12':'24','13':'26','14':'28','15':'30','16':'32'}
CAPS=['Liczba łóżek ogółem','Liczba łóżek intensywnej opieki medycznej','Liczba łóżek intensywnego nadzoru kardiologicznego','Liczba łóżek dla noworodków','Liczba inkubatorów','Liczba łóżek intensywnej terapii','Liczba łóżek intensywnej opieki oparzeń','Liczba łóżek intensywnej opieki toksykologicznej','Liczba łóżek intensywnej terapii noworodka','Liczba łóżek opieki ciągłej dla noworodków po sztucznej wentylacji','Liczba łóżek opieki pośredniej dla noworodków niewymagających wsparcia oddechowego','Liczba łóżek nieinwazyjnej wentylacji mechanicznej','Liczba stanowisk dializacyjnych','Liczba miejsc pobytu dziennego']

# CORE definition for hospital similarity.
# CORE capacity is intended to represent classical acute/inpatient bed structure used alongside JGP.
# Important non-core hospital capabilities are retained separately instead of being discarded.
NON_CORE_VIII = {
    # renal replacement / procedure station rather than comparable ward beds
    '4132':'dialysis','4133':'dialysis',
    # long-term / palliative
    '4170':'chronic_care','4171':'chronic_care','4180':'palliative','4181':'palliative',
    # stationary rehabilitation
    **{str(x):'rehabilitation' for x in range(4300,4312)},
    # radioiodine treatment unit: specialized procedural capability, not general bed capacity
    '4142':'radioiodine_therapy',
    # organizational anaesthesiology services without a stable comparable inpatient bed meaning
    '4262':'anesthesiology_service','4266':'anesthesiology_service',
    # generic one-day treatment units are handled separately: their medical field X decides
    # whether the activity contributes to the CORE JGP profile. Capacity remains separate from 24h beds.
    '4670':'day_treatment','4671':'day_treatment',
    # psychiatry / addiction treatment block
    **{str(x):'psychiatry_addiction' for x in range(4700,4760)},
    # admission/emergency infrastructure
    '4900':'admission_room','4901':'admission_room','4902':'emergency_department','4903':'emergency_department',
    # operating/delivery infrastructure
    '4910':'operating_block','4911':'operating_block','4912':'delivery_room',
    # pharmacy, sterilization, mortuary and stand-alone anaesthesiology support
    **{str(x):'hospital_support' for x in range(4920,4952)},
}

# Minimal normalization of codes whose separate reporting is particularly inconsistent across hospitals.
# Raw VIII is always retained; these families are an additional comparison layer only.
CORE_FAMILY_MAP = {
    '4072':'4070',          # haematologic malignancy unit -> haematology family
    '4106':'4100','4107':'4101',  # cardiac intensive monitoring -> cardiology
    '4222':'4220',          # stroke unit -> neurology
    '4247':'4260','4264':'4260','4265':'4260',  # ICU variants -> adult ICU family
    '4275':'4271',          # paediatric tuberculosis -> paediatric pulmonary/TB family
    '4423':'4421',          # neonatal intensive care subunit -> neonatology family
}

MULTI_HOSPITAL_JGP_EXCLUDE = {
    ('8942814132','01'),('9720927876','01'),('5581766857','02'),('9561949580','02'),
    ('9281739120','04'),('5482277894','05'),('6751209442','05'),('6342846217','06'),
    ('7831559498','06'),('1132457808','07'),('1132883801','07'),('5220002529','07'),
    ('5272441459','07'),('5482277894','08'),('5482277894','09'),('5482277894','10'),
    ('5833162278','11'),('5862286770','11'),('5272441459','12'),('5482277894','12'),
    ('5732299604','12'),('6751209442','12'),('9691554118','12'),('6751209442','14'),
    ('7811618973','15'),('8512537954','16'),
}


# X codes that do NOT make a generic one-day unit (VIII 4670/4671) a CORE/JGP clinical unit.
# We deliberately classify day-treatment activity by X context rather than VIII alone.
# Clinical/surgical specialties not listed here are allowed into CORE day-treatment profile.
NURSING_X_FALLBACK = {
    # Fallback for snapshots where the medical-field name is missing.
    # The primary nursing exclusion is name-based (see is_nursing_x below).
    '83','88','89','90','91','98','100','101','102','103',
}

DAY_TREATMENT_NON_CORE_X = {
    '01',       # anaesthesiology/intensive care used as support in a generic one-day unit
    '10',       # laboratory diagnostics
    '13',       # nuclear medicine (diagnostic/procedural layer; keep outside core bed structure)
    '31',       # radiology and diagnostic imaging
    '33',       # medical rehabilitation
    '55',       # palliative medicine
    '73','74','75','76','77',  # orthodontics/periodontology/prosthetics/general dental profiles
    '78',       # public health
    *NURSING_X_FALLBACK,  # nursing fields (fallback; name-based filter is authoritative)
    '105',      # physiotherapy
    '113',      # radiopharmacy
    '114',      # surdologopedia
}

def is_nursing_x(x, field_name=None):
    """True for nursing medical-field X codes.

    Prefer the RPWDL field name so new/previously unseen nursing codes are excluded
    automatically. The explicit code set is only a fallback when the name is absent.
    """
    x='' if x is None else str(x).strip()
    name = field_name or X_NAME_BY_CODE.get(x, '')
    return 'pielegniarstwo' in norm(name) or (not norm(name) and x in NURSING_X_FALLBACK)

def is_core_day_x(x, field_name=None):
    x='' if x is None else str(x).strip()
    return bool(x) and x not in ('NULL','nan') and x not in DAY_TREATMENT_NON_CORE_X and not is_nursing_x(x, field_name)

def is_core_viii(code):
    code='' if code is None else str(code)
    return bool(re.fullmatch(r'4\d{3}',code)) and code not in NON_CORE_VIII

def core_family(code):
    code=str(code)
    return CORE_FAMILY_MAP.get(code,code)

def _sum_int(df,col):
    if col not in df or not len(df): return 0
    return int(pd.to_numeric(df[col],errors='coerce').fillna(0).sum())

def _capacity_group(df, category):
    codes=sorted(set(df['viii'].astype(str))) if len(df) else []
    return {
        'present': bool(len(df)),
        'beds': _sum_int(df,'Liczba łóżek ogółem'),
        'cells_count': int(len(df)),
        'source_viii': codes,
        'cell_ids': sorted(df['ID Komórki'].astype(str).unique().tolist()) if len(df) else [],
        **({'dialysis_stations':_sum_int(df,'Liczba stanowisk dializacyjnych')} if category=='dialysis' else {}),
        **({'day_places':_sum_int(df,'Liczba miejsc pobytu dziennego')} if category=='day_treatment' else {}),
    }

def enrich_facility_core(f, c, cell_meta, svc_by_cell, cell_rows_by_id=None, canonical_map=None):
    """Add CORE inpatient + CORE one-day X/capacity layers and non-core/special summaries."""
    hids=set(map(str,f.get('source',{}).get('hospital_cell_ids',[])))
    hc=c[c['ID Komórki'].astype(str).isin(hids)].copy() if hids else c.iloc[:0].copy()
    if 'viii' not in hc: hc['viii']=hc.get('kodResortVIII','').fillna('').astype(str)

    # Classical 24h CORE wards: 4xxx excluding explicitly non-core categories, including neither 4670 nor 4671.
    hc['_is_core_inpatient']=hc['viii'].map(is_core_viii)
    cc=hc[hc['_is_core_inpatient']].copy()
    inpatient_ids=set(cc['ID Komórki'].astype(str))

    # Generic one-day units are contextual: X determines whether they contribute to CORE medical profile.
    day=hc[hc['viii'].isin({'4670','4671'})].copy()
    day_core_ids=set()
    day_core_x=set()
    for cid in day['ID Komórki'].astype(str):
        core_x_here={str(X) for IX,fun,X,fld in svc_by_cell.get(cid,()) if is_core_day_x(X, fld)}
        if core_x_here:
            day_core_ids.add(cid); day_core_x.update(core_x_here)
    day_core=day[day['ID Komórki'].astype(str).isin(day_core_ids)].copy()

    ix_ids=inpatient_ids | day_core_ids
    cx,cf,cpx=svc_summary(ix_ids,cell_meta,svc_by_cell)
    # Filter CORE summaries so non-core X attached to a generic day-treatment cell cannot leak in.
    core_x_allowed=set()
    for cid in inpatient_ids:
        core_x_allowed.update(str(X) for IX,fun,X,fld in svc_by_cell.get(cid,()) if X and str(X) not in ('NULL','nan'))
    core_x_allowed.update(day_core_x)
    cx=[x for x in cx if x in core_x_allowed]
    cf=[e for e in cf if e['x'] in core_x_allowed]
    cpx=[e for e in cpx if e['x'] in core_x_allowed]

    raw_types={}
    for code,g in cc.groupby('viii',sort=True):
        names=[]
        if 'Nazwa komórki' in g:
            names=sorted({str(x).strip() for x in g['Nazwa komórki'].dropna() if str(x).strip()})
        raw_types[str(code)]={
            'beds':_sum_int(g,'Liczba łóżek ogółem'),
            'cells_count':int(len(g)),
            'cell_ids':sorted(g['ID Komórki'].astype(str).unique().tolist()),
            'names':names,
            'family':core_family(code),
        }
    fam=defaultdict(lambda:{'beds':0,'cells_count':0,'source_viii':set(),'cell_ids':set()})
    for code,g in cc.groupby('viii',sort=True):
        fc=core_family(code); e=fam[fc]
        e['beds']+=_sum_int(g,'Liczba łóżek ogółem'); e['cells_count']+=int(len(g)); e['source_viii'].add(str(code)); e['cell_ids'].update(g['ID Komórki'].astype(str))
    families={k:{'beds':v['beds'],'cells_count':v['cells_count'],'source_viii':sorted(v['source_viii']),'cell_ids':sorted(v['cell_ids'])} for k,v in sorted(fam.items())}

    cats={}
    for cat in sorted(set(NON_CORE_VIII.values())):
        q=hc[hc['viii'].map(lambda x: NON_CORE_VIII.get(str(x))==cat)]
        cats[cat]=_capacity_group(q,cat)

    # Add explicit split of generic one-day activity into CORE-vs-non-CORE by X context.
    day_all_ids=set(day['ID Komórki'].astype(str))
    day_noncore_ids=day_all_ids-day_core_ids
    cats['day_treatment']['core_jgp_cells_count']=len(day_core_ids)
    cats['day_treatment']['core_jgp_beds']=_sum_int(day_core,'Liczba łóżek ogółem')
    cats['day_treatment']['core_jgp_cell_ids']=sorted(day_core_ids)
    cats['day_treatment']['core_jgp_x_codes']=sorted(day_core_x)
    cats['day_treatment']['non_core_cells_count']=len(day_noncore_ids)
    cats['day_treatment']['non_core_cell_ids']=sorted(day_noncore_ids)

    def any_codes(codes): return bool(len(hc[hc['viii'].isin(set(codes))]))
    special={
        'palliative_ward': cats['palliative'],
        'chronic_care_ward': cats['chronic_care'],
        'rehabilitation_ward': cats['rehabilitation'],
        'psychiatry_or_addiction_ward': cats['psychiatry_addiction'],
        'day_treatment_unit': cats['day_treatment'],
        'dialysis': cats['dialysis'],
        'emergency_department': {'present':any_codes({'4902','4903'}),'source_viii':sorted(set(hc.loc[hc['viii'].isin({'4902','4903'}),'viii']))},
        'admission_room': {'present':any_codes({'4900','4901'}),'source_viii':sorted(set(hc.loc[hc['viii'].isin({'4900','4901'}),'viii']))},
        'operating_block': {'present':any_codes({'4910','4911'}),'source_viii':sorted(set(hc.loc[hc['viii'].isin({'4910','4911'}),'viii']))},
        'delivery_room': {'present':any_codes({'4912'}),'source_viii':sorted(set(hc.loc[hc['viii'].isin({'4912'}),'viii']))},
        'stroke_unit': {'present':any_codes({'4222'}),'source_viii':(['4222'] if any_codes({'4222'}) else [])},
        'cardiac_intensive_monitoring': {'present':any_codes({'4106','4107'}) or _sum_int(hc,'Liczba łóżek intensywnego nadzoru kardiologicznego')>0,'beds':_sum_int(hc,'Liczba łóżek intensywnego nadzoru kardiologicznego'),'source_viii':sorted(set(hc.loc[hc['viii'].isin({'4106','4107'}),'viii']))},
        'icu': {'present':any_codes({'4260','4261','4247','4264','4265'}) or _sum_int(hc,'Liczba łóżek intensywnej terapii')>0,'beds':_sum_int(hc,'Liczba łóżek intensywnej terapii'),'source_viii':sorted(set(hc.loc[hc['viii'].isin({'4260','4261','4247','4264','4265'}),'viii']))},
    }

    f['hospital_x_codes_all']=list(f.get('hospital_x_codes',[]))
    f['hospital_medical_fields_all']=list(f.get('hospital_medical_fields',[]))
    f['hospital_ix_x_profiles_all']=list(f.get('hospital_ix_x_profiles',[]))
    f['hospital_x_codes_core']=cx
    # Conservative supported-X layer used for structural similarity. Full CORE X remains preserved above.
    cell_rows_by_id = cell_rows_by_id or {}
    canonical_map = canonical_map or CANONICAL_X_BY_VIII
    supported_x, latent_x, x_evidence = supported_core_x_layers(ix_ids, cell_rows_by_id, svc_by_cell, canonical_map)
    f['hospital_x_codes_core_full']=list(cx)
    f['hospital_x_codes_core_supported']=supported_x
    f['hospital_x_codes_core_latent']=latent_x
    _sup=set(supported_x); _lat=set(latent_x)
    f['hospital_medical_fields_core_supported']=[e for e in cf if e.get('x') in _sup]
    f['hospital_ix_x_profiles_core_supported']=[e for e in cpx if e.get('x') in _sup]
    f['hospital_medical_fields_core_latent']=[e for e in cf if e.get('x') in _lat]
    f['hospital_x_evidence_core']=x_evidence
    f['hospital_medical_fields_core']=cf
    f['hospital_ix_x_profiles_core']=cpx
    f['core_capacity']={
        'beds_total':_sum_int(cc,'Liczba łóżek ogółem'),  # backward-compatible: classical 24h CORE beds
        'inpatient_beds_total':_sum_int(cc,'Liczba łóżek ogółem'),
        'day_treatment_beds_total':_sum_int(day_core,'Liczba łóżek ogółem'),
        'combined_reported_capacity':_sum_int(cc,'Liczba łóżek ogółem')+_sum_int(day_core,'Liczba łóżek ogółem'),
        'cells_count':int(len(cc)),
        'day_treatment_cells_count':len(day_core_ids),
        'type_count_raw':len(raw_types),
        'family_count':len(families),
        'raw_types':raw_types,
        'families':families,
        'source_cell_ids':sorted(inpatient_ids),
        'day_treatment_source_cell_ids':sorted(day_core_ids),
        'day_treatment_x_codes':sorted(day_core_x),
    }
    f['non_core_capacity']=cats
    f['special_capabilities']=special
    return f


def add_record_aggregates_and_policy(r):
    fs=r.get('facilities',[])
    raw=set(); fam=set(); x=set(); xs=set(); core_beds=0; core_day_beds=0; hospital_beds=0
    for f in fs:
        hospital_beds += int(f.get('capacity',{}).get('Liczba łóżek ogółem',0) or 0)
        core_beds += int(f.get('core_capacity',{}).get('inpatient_beds_total',f.get('core_capacity',{}).get('beds_total',0)) or 0)
        core_day_beds += int(f.get('core_capacity',{}).get('day_treatment_beds_total',0) or 0)
        raw.update(f.get('core_capacity',{}).get('raw_types',{}).keys())
        fam.update(f.get('core_capacity',{}).get('families',{}).keys())
        x.update(f.get('hospital_x_codes_core_full',f.get('hospital_x_codes_core',[])))
        xs.update(f.get('hospital_x_codes_core_supported',f.get('hospital_x_codes_core',[])))
    r['aggregate']={
        'facility_count':len(fs),'hospital_beds_total':hospital_beds,'core_beds_total':core_beds,'core_inpatient_beds_total':core_beds,'core_day_treatment_beds_total':core_day_beds,'core_combined_reported_capacity':core_beds+core_day_beds,
        'core_type_count_raw':len(raw),'core_types_raw':sorted(raw),
        'core_family_count':len(fam),'core_families':sorted(fam),
        'core_x_count':len(x),'core_x_codes':sorted(x),
        'core_x_full_count':len(x),'core_x_full_codes':sorted(x),
        'core_x_supported_count':len(xs),'core_x_supported_codes':sorted(xs),
    }
    key=(str(r.get('nip')),str(r.get('oz_nfz')).zfill(2))
    if not fs:
        r['active_learning_eligible']=False; r['facility_scope']='no_hospital_profile'; r['active_learning_exclusion_reason']='no verified active hospital facility profile in current RPWDL snapshot'
    elif key in MULTI_HOSPITAL_JGP_EXCLUDE:
        r['active_learning_eligible']=False; r['facility_scope']='multi_hospital_jgp_overlap'; r['active_learning_exclusion_reason']='verified >=2 material physical hospitals generating classical JGP under one NIP+OZ_NFZ; hospitalization data cannot separate them'
    else:
        r['active_learning_eligible']=True; r['facility_scope']='single_hospital' if len(fs)==1 else 'multi_hospital_extension_or_non_jgp'; r['active_learning_exclusion_reason']=None
    return r




# Supported-X layer ---------------------------------------------------------
# Full X from RPWDL is preserved, but similarity uses a conservative subset:
#   1) canonical X strongly associated with a specific VIII in the snapshot,
#   2) additional X explicitly supported by the organizational cell name,
#   3) special-capacity fields can confirm an already-reported X (e.g. OINK -> cardiology),
#   4) for generic one-day units 4670/4671, clinical X itself is the specialty signal.
# Canonical VIII->X is inferred from the whole active RPWDL snapshot, not from a single hospital.
CANONICAL_X_BY_VIII = {}
X_NAME_BY_CODE = {}

# High-precision aliases for common clinical fields. Each alternative is a tuple of stems that
# must all occur in the normalized cell name. This is intentionally conservative.
X_NAME_STEM_RULES = {
    '01':[('anestez',),('intensywn','terap')],
    '03':[('chirurg','dziec')], '05':[('chirurg','ogoln')],
    '07':[('wewnetrz',)], '12':[('kardiochirurg',)],
    '20':[('neonatol',)], '21':[('neurochirurg',)], '22':[('neurolog',)],
    '23':[('okulist',)], '24':[('onkolog',)],
    '25':[('ortoped',),('traumatol',),('urazow',)],
    '26':[('laryng',),('otoryn',)], '28':[('pediatr',)],
    '29':[('ginekol',),('polozn',)], '33':[('rehabilit',)],
    '34':[('urolog',)], '37':[('angiolog',)], '39':[('naczyn',)],
    '40':[('chirurg','onkolog')], '41':[('chirurg','plast')],
    '42':[('pulmonol',),('chorob','pluc')], '43':[('diabetol',)],
    '44':[('endokrynol',)], '47':[('gastroenter',),('gastrol',)],
    '48':[('geriatr',)], '49':[('ginekol','onkolog')], '50':[('hematol',)],
    '51':[('hipertens',)], '52':[('reumatol',)], '53':[('kardiol',)],
    '54':[('kardiol','dziec')], '57':[('nefrol',)],
    '58':[('neurolog','dziec')], '59':[('neuropatol',)],
    '60':[('onkolog','dziec')], '61':[('otoryn','dziec'),('laryng','dziec')],
    '67':[('reumatol',)], '71':[('transplant',)],
    '117':[('endokrynol','dziec')], '119':[('intensywn','terap')],
    '123':[('metabol',)], '124':[('perinatol',)],
}

_X_GENERIC_STOP = {
    'medycyna','kliniczna','kliniczny','choroby','chorob','dziedzina','ogolna','ogolny',
    'dziecieca','dzieciecy','dzieci','narzadu','ruchu','oraz','leczenie','zdrowie','opieka',
    'specjalistyczna','specjalistyczny','inne','pozostale','pielegniarstwo'
}

def _stem_token(w):
    w=norm(w)
    return w[:7] if len(w)>=7 else w

def x_supported_by_cell_name(x_code, x_name, cell_name):
    """High-precision support test for an additional X based on the cell's own name."""
    nn=norm(cell_name)
    if not nn: return False
    x=str(x_code)
    rules=X_NAME_STEM_RULES.get(x)
    if rules:
        return any(all(st in nn for st in alt) for alt in rules)
    # Conservative generic fallback: require all meaningful field-name stems.
    toks=[t for t in norm(x_name).split() if len(t)>=5 and t not in _X_GENERIC_STOP]
    stems=[]
    for t in toks:
        st=_stem_token(t)
        if st and st not in stems: stems.append(st)
    return bool(stems) and all(st in nn for st in stems)

def build_canonical_x_map(c_all, s_all, snap, prevalence=0.80):
    """Infer canonical X for each VIII using prevalence across ALL active RPWDL cells."""
    ca=c_all[active_mask(c_all,snap,'Data rozpoczęcia działalności komórki','Data zakończenia działalności komórki','Początek okresu zawieszenia','Koniec okresu zawieszenia')].copy()
    ca['viii']=ca['kodResortVIII'].fillna('').astype(str)
    ca=ca[ca['viii'].str.fullmatch(r'4\d{3}',na=False)]
    ss=s_all[['ID Komórki','Kod resortowy cz. X','Dziedzina medyczna']].copy()
    ss['ID Komórki']=ss['ID Komórki'].astype(str); ca['ID Komórki']=ca['ID Komórki'].astype(str)
    ss=ss[ss['Kod resortowy cz. X'].notna()].drop_duplicates(['ID Komórki','Kod resortowy cz. X'])
    m=ca[['ID Komórki','viii']].merge(ss,on='ID Komórki',how='left')
    den=ca.groupby('viii')['ID Komórki'].nunique().to_dict()
    num=m.dropna(subset=['Kod resortowy cz. X']).groupby(['viii','Kod resortowy cz. X'])['ID Komórki'].nunique()
    out=defaultdict(set)
    for (viii,x),n in num.items():
        if viii in {'4670','4671'}: continue  # generic day-treatment: X is contextual, not canonical
        d=den.get(viii,0)
        if d and n/d >= prevalence: out[str(viii)].add(str(x))
    names={}
    for _,r in ss.dropna(subset=['Dziedzina medyczna']).drop_duplicates('Kod resortowy cz. X').iterrows():
        names[str(r['Kod resortowy cz. X'])]=str(r['Dziedzina medyczna'])
    return {k:sorted(v) for k,v in out.items()}, names

def _special_capacity_supports_x(cr, x_code, x_name):
    """High-precision confirmation of an ALREADY REPORTED X using special capacity.

    Capacity never invents X and only confirms exact medical-field codes where the
    interpretation is sufficiently specific. This intentionally avoids promoting
    paediatric/nursing/other neighbouring X merely because their names share keywords.
    """
    def pos(col):
        try: return float(cr.get(col,0) or 0) > 0
        except Exception: return False
    x=str(x_code)
    evidence=[]
    if x=='53' and pos('Liczba łóżek intensywnego nadzoru kardiologicznego'):
        evidence.append('cardiac_intensive_monitoring_beds')
    if x=='20' and any(pos(c) for c in [
        'Liczba łóżek dla noworodków','Liczba inkubatorów','Liczba łóżek intensywnej terapii noworodka',
        'Liczba łóżek opieki ciągłej dla noworodków po sztucznej wentylacji',
        'Liczba łóżek opieki pośredniej dla noworodków niewymagających wsparcia oddechowego']):
        evidence.append('neonatal_capacity')
    if x in {'01','119'} and pos('Liczba łóżek intensywnej terapii'):
        evidence.append('icu_beds')
    if x=='57' and pos('Liczba stanowisk dializacyjnych'):
        evidence.append('dialysis_stations')
    return evidence

def supported_core_x_layers(cell_ids, cell_rows_by_id, svc_by_cell, canonical_map):
    """Return supported/latent X evidence for CORE cells.

    For ordinary CORE VIII: canonical X always passes; extra X needs name support or a
    high-specificity special-capacity confirmation. For 4670/4671: clinical X is accepted
    because VIII/name are intentionally generic. Capacity confirms but never creates X.
    """
    ev=defaultdict(lambda:{'name':None,'canonical_cells':set(),'name_supported_cells':set(),'special_capacity_cells':set(),'special_capacity_evidence':set(),'day_treatment_cells':set(),'latent_cells':set(),'source_viii':set()})
    for cid in map(str,cell_ids):
        cr=cell_rows_by_id.get(cid,{})
        viii=str(cr.get('viii') or cr.get('kodResortVIII') or '')
        cname=cr.get('Nazwa komórki') or ''
        canon=set(canonical_map.get(viii,()))
        for IX,fun,X,fld in svc_by_cell.get(cid,()):
            X='' if X is None else str(X).strip()
            if not X or X in ('NULL','nan'): continue
            # Nursing fields stay in the full RPWDL profile, but must not affect
            # similarity-ready CORE X SUPPORTED.
            if is_nursing_x(X, fld):
                continue
            e=ev[X]; e['name']=e['name'] or (None if fld is None else str(fld)); e['source_viii'].add(viii)
            if viii in {'4670','4671'} and is_core_day_x(X, fld):
                e['day_treatment_cells'].add(cid)
            elif X in canon:
                e['canonical_cells'].add(cid)
            elif x_supported_by_cell_name(X,fld or X_NAME_BY_CODE.get(X,''),cname):
                e['name_supported_cells'].add(cid)
            else:
                cap_ev=_special_capacity_supports_x(cr,X,fld or X_NAME_BY_CODE.get(X,''))
                if cap_ev:
                    e['special_capacity_cells'].add(cid); e['special_capacity_evidence'].update(cap_ev)
                else:
                    e['latent_cells'].add(cid)
    supported=[]; latent=[]; evidence=[]
    for X,e in sorted(ev.items()):
        support_cells=e['canonical_cells']|e['name_supported_cells']|e['special_capacity_cells']|e['day_treatment_cells']
        obj={'x':X,'name':e['name'],'source_viii':sorted(e['source_viii']),
             'canonical_cells':sorted(e['canonical_cells']),'name_supported_cells':sorted(e['name_supported_cells']),
             'special_capacity_cells':sorted(e['special_capacity_cells']),'special_capacity_evidence':sorted(e['special_capacity_evidence']),
             'day_treatment_cells':sorted(e['day_treatment_cells']),'latent_cells':sorted(e['latent_cells'])}
        evidence.append(obj)
        if support_cells: supported.append(X)
        if e['latent_cells'] and not support_cells: latent.append(X)
    return supported, latent, evidence

def norm(x):
    if pd.isna(x): return ''
    s=str(x).lower().replace('ł','l')
    s=''.join(c for c in unicodedata.normalize('NFKD',s) if not unicodedata.combining(c))
    return re.sub(r'[^a-z0-9]+',' ',s).strip()

def nip(x):
    s=re.sub(r'\D','', '' if pd.isna(x) else str(x)); return s.zfill(10) if s else None

def active_mask(df,snap,start,end,susp_start=None,susp_end=None):
    m=pd.Series(True,index=df.index)
    if start in df:
        d=pd.to_datetime(df[start],errors='coerce'); m &= d.isna()|(d<=snap)
    if end in df:
        d=pd.to_datetime(df[end],errors='coerce'); m &= d.isna()|(d>=snap)
    if susp_start and susp_start in df and susp_end and susp_end in df:
        a=pd.to_datetime(df[susp_start],errors='coerce'); b=pd.to_datetime(df[susp_end],errors='coerce')
        m &= ~(a.notna()&(a<=snap)&(b.isna()|(b>=snap)))
    return m

def good(v): return not pd.isna(v) and str(v).strip() not in ('','nan','NULL','None')

def building_root(x):
    if not good(x): return ''
    s=norm(x)
    m=re.search(r'\d+',s)
    return m.group(0) if m else s

def site_key_row(r):
    simc=str(r.get('Kod SIMC')).strip() if good(r.get('Kod SIMC')) else ''
    ul=str(r.get('Kod ulicy')).strip() if good(r.get('Kod ulicy')) else ''
    city=norm(r.get('Miejscowość')); street=norm(r.get('Ulica')); b=building_root(r.get('Budynek'))
    # Deliberately collapse 2 / 2A / 2-2A / 2/4 to street + base building number.
    # Physical site key deliberately uses normalized city + street + base building number.
    # SIMC/TERYT may differ between districts of the same city (notably Krakow), which otherwise
    # creates false facilities at the exact same street address.
    if city and b: return f'city:{city}|street:{street}|b:{b}'
    if simc and b:
        street_part=street or ('ulcode '+ul if ul else '')
        return f'simc:{simc}|street:{street_part}|b:{b}'
    return ''

def city_key(r): return norm(r.get('Miejscowość'))

def addr_obj(r):
    def v(c): return None if c not in r or pd.isna(r[c]) else str(r[c]).strip()
    pc=v('Kod pocztowy') or v('Kodpocztowy')
    return {'city':v('Miejscowość'),'street':v('Ulica'),'building':v('Budynek'),'postal_code':pc,'teryt':v('Teryt'),'simc':v('Kod SIMC'),'street_code':v('Kod ulicy')}

def is_hospital_anchor_name(name):
    n=norm(name)
    if not n: return False
    # Exact noun szpital; not merely "szpitalny/szpitalna".
    if re.search(r'(^| )szpital($| )',n): return True
    if 'lecznictwo szpitalne' in n: return True
    return False

def load_targets() -> list[dict[str, Any]]:
    """Świadczeniodawcy najnowszego roku hospitalizacji: para OW NFZ + NIP, nazwa i miasto."""
    year = max(json.loads((HOSPITALIZATIONS / "index.json").read_text(encoding="utf-8"))["years"])
    with gzip.open(HOSPITALIZATIONS / f"{year}.json.gz", "rt", encoding="utf-8") as handle:
        rows = json.load(handle)["facilities"]
    return [{"source_index": i, "oz_nfz": str(ow).zfill(2), "nip": nip(number), "source_name": name, "source_city": city}
            for i, (ow, number, name, city) in enumerate(row[:4] for row in rows)]

def svc_summary(cell_ids, cell_meta, svc_by_cell):
    x=defaultdict(lambda:{'name':None,'ix':set(),'cells':set(),'viii':set()}); pairs={}
    for cid in cell_ids:
        viii=cell_meta.get(cid)
        for IX,fun,X,fld in svc_by_cell.get(cid,()):
            X='' if pd.isna(X) else str(X).strip()
            IX='' if pd.isna(IX) else str(IX).strip()
            fun=None if pd.isna(fun) else str(fun)
            fld=None if pd.isna(fld) else str(fld)
            if not X or X in ('NULL','nan'): continue
            e=x[X]; e['name']=e['name'] or fld; e['cells'].add(cid)
            if viii:e['viii'].add(viii)
            if IX and IX not in ('NULL','nan'):
                e['ix'].add(IX); q=pairs.setdefault((IX,X),{'ix':IX,'function':fun,'x':X,'field':fld,'cells':set()}); q['cells'].add(cid)
    return sorted(x),[{'x':X,'name':e['name'],'ix_codes':sorted(e['ix']),'source_cells':sorted(e['cells']),'source_viii':sorted(e['viii'])} for X,e in sorted(x.items())],[{**{k:v for k,v in q.items() if k!='cells'},'source_cells':sorted(q['cells'])} for _,q in sorted(pairs.items())]


# Verified provider-specific facility overrides. These encode public/official organizational reality
# where generic RPWDL address/unit heuristics cannot distinguish a multi-site single hospital from
# genuinely separate hospitals. Keys are (NIP, OZ_NFZ).
FACILITY_OVERRIDES = {
    ('7122409395','03'): {'action':'merge_all','reason':'WSS Wyszynskiego Lublin: one hospital operating at multiple Lublin addresses'},
    ('9221287157','03'): {'action':'merge_all','reason':'Szczebrzeszyn: Kosciuszki 25 and Plac T. Kosciuszki 25 are the same site'},
    ('5993168108','04'): {'action':'merge_all','reason':'WSzW Gorzow: one hospital with Dekerta and Walczaka hospital locations'},
    ('7282246128','05'): {'action':'merge_all','reason':'CSK UM Lodz: one Central Clinical Hospital; Sterlinga activity incorporated into CSK/CKD structure'},
    ('6762083306','06'): {'action':'merge_all','reason':'Szpital Dietla: one specialist hospital operating at Skarbowa and Focha'},
    ('1181417683','07'): {'action':'merge_all','reason':'Szpital Bielanski: Warszawski Instytut Zdrowia Kobiet is part of Szpital Bielanski'},
    ('5252095155','07'): {'action':'merge_all','reason':'Warszawski Szpital dla Dzieci: Przykoszarowa is a branch/location of the same hospital'},
    ('9570730409','11'): {'action':'merge_all','reason':'UCK Gdansk: one university clinical center across multiple Gdansk locations'},
    ('6312658474','12'): {'action':'merge_all','reason':'Szpital Miejski Gliwice: current public structure is one hospital across Radiowa/Kosciuszki/Zygmunta Starego'},
    ('9372662340','12'): {'action':'merge_all','reason':'BCO-Szpital Miejski Bielsko-Biala: one hospital across Wyzwolenia/Wyspianskiego/Emilii Plater'},
    ('9542274017','12'): {'action':'merge_all','reason':'UCK SUM Katowice: one UCK with Ceglana and Ligota locations'},
    ('7792033466','15'): {'action':'merge_all','reason':'USK Poznan: one university hospital operating at multiple Poznan locations'},
    ('7842008454','15'): {'action':'merge_all','reason':'Szpital Pomnik Chrztu Polski Gniezno: one hospital, multiple buildings/addresses'},
    ('3020002009','16'): {'action':'merge_all','reason':'RCM Bialogard: one regional medical center/hospital, addresses reflect campus/history rather than separate hospitals'},

    # Partial cleanups: remove stale/administrative zero-bed anchors while preserving real separate hospitals.
    ('9462329207','03'): {'action':'drop_address','contains':['chodzki','13'], 'reason':'EyeMed: current hospital is Krasnicka 27; Chodzki 13 is outpatient location'},
    ('5222874966','06'): {'action':'drop_address','contains':['topolowa','16'], 'reason':'OKOKLINIK Chrzanow: current hospital location is Popieluszki 1; Topolowa 16 is legacy'},
    ('5220002529','07'): {'action':'drop_address','contains':['nielubowicza','5'], 'reason':'UCK WUM: official structure has three hospitals; zero-bed Nielubowicza anchor belongs to CSK Banacha campus'},
    ('6550000238','13'): {'action':'drop_address','contains':['rzewuskiego','4'], 'reason':'Uzdrowisko Busko: zero-bed duplicate/administrative Gorka anchor; real hospitals are Gorka Starkiewicza and Krystyna Rzewuskiego'},
}

def _facility_address_text(f):
    parts=[]
    for a in [f.get('primary_address')]+list(f.get('addresses') or []):
        if not a: continue
        parts += [str(a.get('city') or ''), str(a.get('street') or ''), str(a.get('building') or '')]
    return norm(' '.join(parts))

def _merge_facility_objects(fs, t, c, cell_meta, svc_by_cell):
    """Merge already-built facility objects by source cell IDs and recompute all profiles."""
    if len(fs)==1: return fs[0]
    hids=set(); oids=set(); sids=set(); zids=set(); uids=set(); unames=set(); anames=set(); sites=set(); addrs=[]; seen=set(); addr_sources=set()
    for f in fs:
        src=f.get('source',{})
        hids.update(map(str,src.get('hospital_cell_ids',[]))); oids.update(map(str,src.get('outpatient_cell_ids',[]))); sids.update(map(str,src.get('support_cell_ids',[])))
        zids.update(map(str,f.get('hospital_zoz_ids',[]))); uids.update(map(str,f.get('hospital_unit_ids',[])))
        unames.update(f.get('hospital_unit_names',[])); anames.update(f.get('anchor_unit_names',[])); sites.update(f.get('site_keys',[])); addr_sources.update(src.get('address_sources',[]))
        for a in f.get('addresses',[]):
            k=json.dumps(a,sort_keys=True,ensure_ascii=False)
            if k not in seen: addrs.append(a); seen.add(k)
    def qids(ids): return c[c['ID Komórki'].astype(str).isin(ids)] if ids else c.iloc[:0].copy()
    hc=qids(hids); oc=qids(oids); sc=qids(sids); aids=hids|oids|sids
    hx,hf,hpx=svc_summary(hids,cell_meta,svc_by_cell); ox,of,opx=svc_summary(oids,cell_meta,svc_by_cell); sx,sf,spx=svc_summary(sids,cell_meta,svc_by_cell); ax,af,apx=svc_summary(aids,cell_meta,svc_by_cell)
    # Prefer the largest inpatient component as primary address, while retaining every member address.
    primary=max(fs,key=lambda f:f.get('capacity',{}).get('Liczba łóżek ogółem',0))
    return {
        'facility_id':f"{t['nip']}-{t['oz_nfz']}-01", 'name':t.get('source_name') or primary.get('name') or 'Placówka szpitalna',
        'primary_address':primary.get('primary_address'), 'addresses':addrs, 'site_keys':sorted(sites),
        'hospital_zoz_ids':sorted(zids),'hospital_unit_ids':sorted(uids),'hospital_unit_names':sorted(unames),'anchor_unit_names':sorted(anames),
        'hospital_cells_count':len(hc),'hospital_4xxx_cells_count':len(hc),'outpatient_cells_count':len(oc),'support_cells_count':len(sc),
        'capacity':{col:int(pd.to_numeric(hc[col],errors='coerce').fillna(0).sum()) for col in CAPS},
        'hospital_x_codes':hx,'hospital_medical_fields':hf,'hospital_ix_x_profiles':hpx,
        'outpatient_x_codes':ox,'outpatient_medical_fields':of,'outpatient_ix_x_profiles':opx,
        'support_x_codes':sx,'support_medical_fields':sf,'support_ix_x_profiles':spx,
        'all_x_codes':ax,'all_medical_fields':af,'all_ix_x_profiles':apx,
        'outpatient_assignment_method':'merged verified multi-site hospital; source rules preserved per component',
        'source':{'address_sources':sorted(addr_sources),'hospital_cell_ids':sorted(hids),'outpatient_cell_ids':sorted(oids),'support_cell_ids':sorted(sids)},
        'verified_override': True,
    }

def apply_facility_override(facilities, t, c, cell_meta, svc_by_cell):
    rule=FACILITY_OVERRIDES.get((t['nip'],t['oz_nfz']))
    if not rule: return facilities, None
    action=rule['action']
    if action=='merge_all' and facilities:
        return [_merge_facility_objects(facilities,t,c,cell_meta,svc_by_cell)], rule['reason']
    if action=='drop_address':
        toks=[norm(x) for x in rule.get('contains',[])]
        kept=[f for f in facilities if not all(tok in _facility_address_text(f) for tok in toks)]
        return kept, rule['reason']
    return facilities, None

def snapshot_date(register: Path) -> str:
    """Dzień eksportu rejestru z pliku Info.txt (RRRR-MM-DD)."""
    found = re.search(r"\d{4}-\d{2}-\d{2}", (register / "Info.txt").read_text(encoding="utf-8-sig"))
    if not found:
        raise SystemExit(f"{register / 'Info.txt'}: brak daty eksportu rejestru")
    return found.group(0)


def read_register(register: Path) -> dict[str, pd.DataFrame]:
    return {name: pd.read_csv(register / f"{name}.csv", sep=";", dtype=str, encoding="utf-8-sig", low_memory=False) for name in TABLES}


def build_records(targets: list[dict[str, Any]], register: dict[str, pd.DataFrame], day: str) -> list[dict[str, Any]]:
    """Rekordy świadczeniodawców `targets` według rejestru w dniu `day` (RRRR-MM-DD)."""
    snap=pd.Timestamp(day)
    p,z_raw,u,c,s=(register[name] for name in TABLES)
    # Build canonical VIII->X on the whole active RPWDL snapshot before narrowing to the target providers.
    global CANONICAL_X_BY_VIII, X_NAME_BY_CODE
    CANONICAL_X_BY_VIII, X_NAME_BY_CODE = build_canonical_x_map(c, s, snap)
    wanted={t['nip'] for t in targets}; p=p.assign(nip=p.NIP.map(nip))
    p=p[p.nip.isin(wanted)&active_mask(p,snap,'Data rozpoczęcia działalności','Data zakończenia działalności')]
    deleted=pd.to_datetime(p['Data wykreślenia z rejestru'],errors='coerce'); p=p[deleted.isna()|(deleted>=snap)]
    b2n=dict(zip(p['ID Księgi'],p.nip)); books=set(b2n)
    z_all=z_raw[z_raw['ID Księgi'].isin(books)].copy(); z_all['nip']=z_all['ID Księgi'].map(b2n); z_all['site_key']=[site_key_row(r) for _,r in z_all.iterrows()]; z_all['city_key']=[city_key(r) for _,r in z_all.iterrows()]
    z=z_all[active_mask(z_all,snap,'Data rozpoczęcia działalności','Data zakończenia działalności')].copy()
    u=u[u['ID Księgi'].isin(books)&active_mask(u,snap,'Data rozpoczęcia działalności JO','Data zakończenia działalności JO','Początek okresu zawieszenia','Koniec okresu zawieszenia')].copy(); u['site_key']=[site_key_row(r) for _,r in u.iterrows()]; u['city_key']=[city_key(r) for _,r in u.iterrows()]
    c=c[c['ID Księgi'].isin(books)&active_mask(c,snap,'Data rozpoczęcia działalności komórki','Data zakończenia działalności komórki','Początek okresu zawieszenia','Koniec okresu zawieszenia')].copy().drop_duplicates(['ID ZOZ','ID Jednostki','ID Komórki'])
    for col in CAPS:c[col]=pd.to_numeric(c[col].replace('NULL',pd.NA),errors='coerce').fillna(0).astype(int)
    c['site_key']=[site_key_row(r) for _,r in c.iterrows()]; c['city_key']=[city_key(r) for _,r in c.iterrows()]
    c['viii']=c['kodResortVIII'].fillna('').astype(str); c['is_4xxx']=c['viii'].str.match(r'^4\d{3}$'); c['is_1xxx']=c['viii'].str.match(r'^1\d{3}$'); c['woj']=c['Teryt'].fillna('').astype(str).str[:2]

    # RPWDL export occasionally leaves current active cells/units linked to a predecessor ZOZ ID
    # although a replacement active type-1 ZOZ exists under the same NIP. Repair only conservative,
    # same-NIP/same-city cases; never cross NIP.
    active_type1=z[z['Rodzaj działalności'].eq('1')].copy()
    active_type1_ids=set(active_type1['ID ZOZ'].astype(str))
    hist_type1=z_all[z_all['Rodzaj działalności'].eq('1')].copy()
    c['_zid']=c['ID ZOZ'].astype(str)
    remap={}
    for oldz, cg in c[c['is_4xxx'] & ~c['_zid'].isin(active_type1_ids)].groupby('_zid'):
        oldrow=hist_type1[hist_type1['ID ZOZ'].astype(str).eq(oldz)]
        if not len(oldrow): continue
        nr=oldrow.iloc[0]; nn=nr.get('nip')
        cand=active_type1[active_type1['nip'].eq(nn)]
        if not len(cand): continue
        cell_cities={x for x in cg['city_key'] if x}
        cell_sites={x for x in cg['site_key'] if x}
        ranked=[]
        for _,ar in cand.iterrows():
            score=0
            if ar['site_key'] and ar['site_key'] in cell_sites: score+=4
            if ar['city_key'] and ar['city_key'] in cell_cities: score+=2
            if ar['city_key'] and ar['city_key']==nr['city_key']: score+=1
            if score: ranked.append((score,str(ar['ID ZOZ'])))
        ranked=sorted(ranked,reverse=True)
        # Unique active type-1 in the same cell city is also safe when the site moved (e.g. LUMOS).
        if not ranked and len(cand)==1 and (not cell_cities or cand.iloc[0]['city_key'] in cell_cities):
            ranked=[(1,str(cand.iloc[0]['ID ZOZ']))]
        if ranked and (len(ranked)==1 or ranked[0][0]>ranked[1][0]): remap[oldz]=ranked[0][1]
    if remap:
        c['ID ZOZ']=c['_zid'].map(remap).fillna(c['_zid'])
        if 'ID ZOZ' in u: u['ID ZOZ']=u['ID ZOZ'].astype(str).map(remap).fillna(u['ID ZOZ'].astype(str))
    c.drop(columns=['_zid'],inplace=True)

    s=s[s['ID Komórki'].isin(set(c['ID Komórki']))].drop_duplicates(); svc_by_cell=defaultdict(list)
    for r in s.itertuples(index=False,name=None):
        uid,cid,IX,fun,X,fld=r[:6]; svc_by_cell[str(cid)].append(('' if pd.isna(IX) else str(IX),None if pd.isna(fun) else str(fun),'' if pd.isna(X) else str(X),None if pd.isna(fld) else str(fld)))
    cell_meta=dict(zip(c['ID Komórki'].astype(str),c['viii']))
    cell_rows_by_id={str(r['ID Komórki']):r for _,r in c.iterrows()}
    zoz_by_nip={k:g.copy() for k,g in z.groupby('nip')}; units_by_id={str(k):g.iloc[0] for k,g in u.groupby('ID Jednostki')}; units_by_zoz={str(k):g.copy() for k,g in u.groupby('ID ZOZ')}; cells_by_zoz={str(k):g.copy() for k,g in c.groupby('ID ZOZ')}; cells_by_unit={str(k):g.copy() for k,g in c.groupby('ID Jednostki')}
    results=[]
    for t in targets:
        allz=zoz_by_nip.get(t['nip'],z.iloc[:0]); type1=allz[allz['Rodzaj działalności'].eq('1')].copy(); woj=OW_TO_TERYT.get(t['oz_nfz']); selected=[]
        for _,zr in type1.iterrows():
            zid=str(zr['ID ZOZ']); hg=cells_by_zoz.get(zid,c.iloc[:0]); hg=hg[hg['is_4xxx']]
            if woj and len(hg) and hg['woj'].eq(woj).any(): selected.append(zid)
            elif woj and str(zr.get('Teryt','')).startswith(woj): selected.append(zid)
        if not selected:
            cityn=norm(t['source_city'])
            for _,zr in type1.iterrows():
                zid=str(zr['ID ZOZ']); hg=cells_by_zoz.get(zid,c.iloc[:0]); hg=hg[hg['is_4xxx']]
                if len(hg) and hg['Miejscowość'].map(norm).eq(cityn).any(): selected.append(zid)
        selected=sorted(set(selected))
        cityn=norm(t['source_city'])
        geo_mode='oz_nfz'
        # Controlled fallback: if OW-based candidates have no active hospital 4xxx cells in that OW,
        # resolve only inside the same NIP using the source city. This catches known NFZ-OW mismatches
        # (e.g. 1 WSzK Lublin, Medinet Wroclaw) without ever crossing NIP.
        def has_target_4xxx(zids):
            for zzid in zids:
                q=cells_by_zoz.get(zzid,c.iloc[:0]); q=q[q['is_4xxx']]
                if woj and len(q[q['woj'].eq(woj)]): return True
            return False
        if (not selected) or (selected and not has_target_4xxx(selected)):
            city_selected=[]
            for _,zr in type1.iterrows():
                zid=str(zr['ID ZOZ']); q=cells_by_zoz.get(zid,c.iloc[:0]); q=q[q['is_4xxx']]
                if len(q) and q['city_key'].eq(cityn).any(): city_selected.append(zid)
                elif cityn and zr['city_key']==cityn and len(q): city_selected.append(zid)
            if city_selected:
                selected=sorted(set(city_selected)); geo_mode='source_city_fallback'

        # Unit sites with active hospital (VIII 4xxx) cells in the target geography.
        unit_sites=[]; covered_units=set()
        for zid in selected:
            zr=type1[type1['ID ZOZ'].astype(str).eq(zid)].iloc[0]
            for _,ur in units_by_zoz.get(zid,u.iloc[:0]).iterrows():
                uid=str(ur['ID Jednostki']); cg=cells_by_unit.get(uid,c.iloc[:0]); hg=cg[cg['is_4xxx']].copy()
                if geo_mode=='oz_nfz' and woj:
                    local=hg[hg['woj'].eq(woj)]
                    if len(local): hg=local
                    elif not str(ur.get('Teryt','')).startswith(woj): continue
                elif geo_mode=='source_city_fallback':
                    local=hg[hg['city_key'].eq(cityn)]
                    if len(local): hg=local
                    elif ur['city_key']!=cityn: continue
                if not len(hg): continue
                sk=ur['site_key']; ck=ur['city_key']; source='unit'
                if not sk:
                    vc=hg.loc[hg.site_key.ne(''),'site_key'].value_counts()
                    if len(vc): sk=vc.index[0]; source='modal_4xxx_cell'
                if not ck:
                    vc=hg.loc[hg.city_key.ne(''),'city_key'].value_counts()
                    if len(vc): ck=vc.index[0]
                if not sk: sk=zr['site_key']; source='zoz'
                if not ck: ck=zr['city_key']
                beds=int(hg['Liczba łóżek ogółem'].sum())
                unit_sites.append({'zid':zid,'uid':uid,'name':str(ur.get('Nazwa') or ''),'row':ur,'site_key':sk,'city_key':ck,'beds':beds,'cell_count':int(len(hg)),'anchor':is_hospital_anchor_name(ur.get('Nazwa')),'address_source':source})
                covered_units.add(uid)

        # Collapse unit candidates by physical site first.
        site_nodes={}
        for us in unit_sites:
            sk=us['site_key'] or f"unit:{us['uid']}"
            n=site_nodes.setdefault(sk,{'site_key':sk,'city_key':us['city_key'],'zids':set(),'uids':set(),'names':set(),'rows':[],'beds':0,'cells':0,'explicit_anchor':False,'orphan_only':False,'address_sources':set()})
            n['orphan_only']=False; n['zids'].add(us['zid']); n['uids'].add(us['uid']); n['names'].add(us['name']); n['rows'].append(us['row']); n['beds']+=us['beds']; n['cells']+=us['cell_count']; n['explicit_anchor'] |= us['anchor']; n['address_sources'].add(us['address_source'])

        # Orphan hospital cells (missing/unusable active unit) become site nodes, but only after OW filter.
        orphan_cells=defaultdict(list)
        for zid in selected:
            zr=type1[type1['ID ZOZ'].astype(str).eq(zid)].iloc[0]
            hg=cells_by_zoz.get(zid,c.iloc[:0]); hg=hg[hg['is_4xxx']].copy()
            if geo_mode=='oz_nfz' and woj:
                local=hg[hg['woj'].eq(woj)]
                if len(local): hg=local
                elif not str(zr.get('Teryt','')).startswith(woj): hg=hg.iloc[:0]
            elif geo_mode=='source_city_fallback':
                local=hg[hg['city_key'].eq(cityn)]
                if len(local): hg=local
                elif zr['city_key']!=cityn: hg=hg.iloc[:0]
            for _,cr in hg.iterrows():
                uid='' if pd.isna(cr['ID Jednostki']) else str(cr['ID Jednostki'])
                if uid and uid in covered_units: continue
                sk=cr['site_key'] or zr['site_key'] or f"orphan:{zid}:{cr['ID Komórki']}"; ck=cr['city_key'] or zr['city_key']
                orphan_cells[sk].append((zid,uid,str(cr['ID Komórki']),cr))
                n=site_nodes.setdefault(sk,{'site_key':sk,'city_key':ck,'zids':set(),'uids':set(),'names':set(),'rows':[],'beds':0,'cells':0,'explicit_anchor':False,'orphan_only':False,'address_sources':set()})
                n['zids'].add(zid); n['orphan_only'] = (len(n['uids'])==0); n['beds']+=int(cr['Liczba łóżek ogółem']); n['cells']+=1; n['address_sources'].add('orphan_4xxx_cell')

        # Facility anchor assignment per ZOZ. Strong hospital-named sites stay separate. Otherwise the ZOZ's
        # address (or largest hospital site) is the main anchor; non-anchor sites in the same city join it.
        parent={sk:sk for sk in site_nodes}
        def find(x):
            while parent[x]!=x:
                parent[x]=parent[parent[x]]; x=parent[x]
            return x
        def union(a,b):
            a,b=find(a),find(b)
            if a!=b: parent[b]=a

        for zid in selected:
            nodes=[n for n in site_nodes.values() if zid in n['zids']]
            if not nodes: continue
            zr=type1[type1['ID ZOZ'].astype(str).eq(zid)].iloc[0]
            anchors=[n for n in nodes if n['explicit_anchor']]
            # If there is no explicit hospital-named unit, use the site at the ZOZ address; otherwise largest site.
            if not anchors:
                zsk=zr['site_key']; match=[n for n in nodes if zsk and n['site_key']==zsk]
                anchors=match[:1] if match else [max(nodes,key=lambda n:(n['beds'],n['cells']))]
            anchors_by_city=defaultdict(list)
            for n in anchors: anchors_by_city[n['city_key']].append(n)
            for n in nodes:
                if n in anchors: continue
                same_city=anchors_by_city.get(n['city_key'],[])
                if same_city and not n.get('orphan_only'):
                    # Internal clinic/department sites with an organizational unit attach to the dominant
                    # hospital anchor. Orphan 4xxx address sites stay separate: without a parent unit,
                    # collapsing a different physical address would silently merge a potentially real facility.
                    amax=max(same_city,key=lambda q:(q['beds'],q['cells']))
                    union(amax['site_key'],n['site_key'])
                elif same_city and n.get('orphan_only'):
                    continue
                else:
                    # Distinct city under the same ZOZ is a separate physical facility. Merge its non-anchor
                    # sites into one city cluster, unless explicit anchors exist there (handled above).
                    peers=[q for q in nodes if q['city_key']==n['city_key'] and not q['explicit_anchor']]
                    if peers:
                        base=max(peers,key=lambda q:(q['beds'],q['cells']))
                        for q in peers: union(base['site_key'],q['site_key'])

        # The same physical site of several type-1 ZOZs is already one node: site_nodes are keyed by site key.

        groups=defaultdict(list)
        for sk in site_nodes: groups[find(sk)].append(sk)
        facilities=[]
        for gi,(root,site_keys) in enumerate(sorted(groups.items()),1):
            nodes=[site_nodes[x] for x in site_keys]; zids=set().union(*(n['zids'] for n in nodes)); uids=set().union(*(n['uids'] for n in nodes)); names=set().union(*(n['names'] for n in nodes)); names={x for x in names if x}
            # Choose primary site: explicit hospital anchor first, then largest beds.
            primary=max(nodes,key=lambda n:(1 if n['explicit_anchor'] else 0,n['beds'],n['cells']))
            rep=primary['rows'][0] if primary['rows'] else orphan_cells[primary['site_key']][0][3]

            # Hospital cells = ONLY VIII 4xxx from facility units + orphan 4xxx belonging to member sites.
            hp=[]; linked_nonhospital=[]
            for uid in sorted(uids):
                q=cells_by_unit.get(uid,c.iloc[:0]).copy()
                if geo_mode=='oz_nfz' and woj and len(q):
                    h=q[q['is_4xxx'] & q['woj'].eq(woj)] if q['woj'].eq(woj).any() else q[q['is_4xxx']]
                elif geo_mode=='source_city_fallback' and len(q):
                    local=q[q['is_4xxx'] & q['city_key'].eq(cityn)]
                    h=local if len(local) else q[q['is_4xxx']]
                else: h=q[q['is_4xxx']]
                if len(h): hp.append(h)
                nh=q[~q['is_4xxx']]
                if len(nh): linked_nonhospital.append(nh)
            for sk in site_keys:
                rows=orphan_cells.get(sk,[])
                if rows:
                    ids={x[2] for x in rows}; q=c[c['ID Komórki'].astype(str).isin(ids) & c['is_4xxx']]
                    if len(q): hp.append(q)
            hc=pd.concat(hp,ignore_index=True).drop_duplicates(['ID ZOZ','ID Jednostki','ID Komórki']) if hp else c.iloc[:0].copy()

            # Non-hospital cells linked by organization plus same-site cells anywhere under same NIP.
            nparts=list(linked_nonhospital)
            member_sites=set(site_keys)
            for _,oz in allz.iterrows():
                ozid=str(oz['ID ZOZ']); q=cells_by_zoz.get(ozid,c.iloc[:0]).copy()
                if not len(q): continue
                eff=[]
                for _,cr in q.iterrows():
                    sk=cr['site_key']
                    if not sk:
                        ur=units_by_id.get(str(cr['ID Jednostki'])); sk=ur['site_key'] if ur is not None else ''
                    if not sk: sk=oz['site_key']
                    eff.append(sk)
                q=q.assign(_eff_site=eff); q=q[q['_eff_site'].isin(member_sites) & ~q['is_4xxx']]
                if len(q): nparts.append(q)
            nc=pd.concat(nparts,ignore_index=True).drop_duplicates(['ID ZOZ','ID Jednostki','ID Komórki']) if nparts else c.iloc[:0].copy()
            oc=nc[nc['is_1xxx']].copy(); sc=nc[~nc['is_1xxx']].copy()

            hids=set(hc['ID Komórki'].astype(str)); oids=set(oc['ID Komórki'].astype(str)); sids=set(sc['ID Komórki'].astype(str)); aids=hids|oids|sids
            hx,hf,hpx=svc_summary(hids,cell_meta,svc_by_cell); ox,of,opx=svc_summary(oids,cell_meta,svc_by_cell); sx,sf,spx=svc_summary(sids,cell_meta,svc_by_cell); ax,af,apx=svc_summary(aids,cell_meta,svc_by_cell)
            anchor_names=sorted({nm for n in nodes if n['explicit_anchor'] for nm in n['names'] if nm})
            if anchor_names:
                fname=' / '.join(anchor_names)
            else:
                single_name=next(iter(names)) if len(names)==1 else None
                internal_prefix=('dzial ','klinika ','oddzial ','blok ','apteka ','pracownia ','izba ','stacja ','zaklad ')
                if single_name and not norm(single_name).startswith(internal_prefix):
                    fname=single_name
                else:
                    zn=[]
                    for zid in sorted(zids):
                        zz=type1[type1['ID ZOZ'].astype(str).eq(zid)]
                        if len(zz) and good(zz.iloc[0].get('Nazwa')): zn.append(str(zz.iloc[0]['Nazwa']))
                    fname=' / '.join(sorted(set(zn))) if zn else (sorted(names,key=len)[0] if names else 'Placówka szpitalna')
            addresses=[]
            seen=set()
            for n in sorted(nodes,key=lambda q:(q['site_key']!=primary['site_key'],-q['beds'])):
                rr=n['rows'][0] if n['rows'] else (orphan_cells[n['site_key']][0][3] if orphan_cells.get(n['site_key']) else rep)
                ao=addr_obj(rr); k=json.dumps(ao,sort_keys=True,ensure_ascii=False)
                if k not in seen: addresses.append(ao); seen.add(k)
            facilities.append({
                'facility_id':f"{t['nip']}-{t['oz_nfz']}-{gi:02d}",'name':fname,'primary_address':addr_obj(rep),'addresses':addresses,'site_keys':sorted(site_keys),
                'hospital_zoz_ids':sorted(zids),'hospital_unit_ids':sorted(uids),'hospital_unit_names':sorted(names),'anchor_unit_names':anchor_names,
                'hospital_cells_count':len(hc),'hospital_4xxx_cells_count':len(hc),'outpatient_cells_count':len(oc),'support_cells_count':len(sc),
                'capacity':{col:int(hc[col].sum()) for col in CAPS},
                'hospital_x_codes':hx,'hospital_medical_fields':hf,'hospital_ix_x_profiles':hpx,
                'outpatient_x_codes':ox,'outpatient_medical_fields':of,'outpatient_ix_x_profiles':opx,
                'support_x_codes':sx,'support_medical_fields':sf,'support_ix_x_profiles':spx,
                'all_x_codes':ax,'all_medical_fields':af,'all_ix_x_profiles':apx,
                'outpatient_assignment_method':'non-4xxx cells from hospital units + same-NIP cells at any member physical site; outpatient profile restricted to VIII 1xxx',
                'source':{'address_sources':sorted(set().union(*(n['address_sources'] for n in nodes))),'hospital_cell_ids':sorted(hids),'outpatient_cell_ids':sorted(oids),'support_cell_ids':sorted(sids)}
            })
        facilities, override_reason = apply_facility_override(facilities,t,c,cell_meta,svc_by_cell)
        # Re-number facility IDs after any verified merge/drop.
        for _i,_f in enumerate(facilities,1): _f['facility_id']=f"{t['nip']}-{t['oz_nfz']}-{_i:02d}"
        # Add CORE/non-CORE clinical layers after verified merge/drop decisions.
        for _f in facilities: enrich_facility_core(_f,c,cell_meta,svc_by_cell,cell_rows_by_id,CANONICAL_X_BY_VIII)
        # Disambiguate repeated generic names by city.
        name_counts=defaultdict(int)
        for f in facilities: name_counts[f['name']]+=1
        for f in facilities:
            if name_counts[f['name']]>1 and f['primary_address'].get('city'):
                f['name']=f"{f['name']} – {f['primary_address']['city']}"
        # Every active place of the provider; independent of facilities[] above.
        registry_zoz, registry_facilities, registry_aggregate, registry_unassigned_cells = build_registry_layer(
            target=t,
            all_zoz=allz,
            cells_by_zoz=cells_by_zoz,
            units_by_id=units_by_id,
            svc_by_cell=svc_by_cell,
            caps=CAPS,
            model_facilities=facilities,
            woj=woj,
            source_city_key=cityn,
            geography_mode=geo_mode,
            non_core_viii=NON_CORE_VIII,
        )
        _rr={**t,'match_method':'NIP+OZ_NFZ -> active type1 ZOZ -> hospital anchor/site clustering' + ('; controlled NIP+source_city fallback' if geo_mode=='source_city_fallback' else ''),'geography_mode':geo_mode,'active_type1_zoz_count':len(selected),'active_type1_zoz_ids':sorted(selected),'facility_count':len(facilities),'verified_override':override_reason,'facilities':facilities,'registry_zoz':registry_zoz,'registry_facilities':registry_facilities,'registry_aggregate':registry_aggregate,'registry_unassigned_cells':registry_unassigned_cells}
        results.append(add_record_aggregates_and_policy(_rr))
    return results


def read_supplement() -> list[dict[str, str]]:
    with SUPPLEMENT.open(encoding="utf-8") as handle:
        return [{key: value.strip() for key, value in row.items()} for row in csv.DictReader(handle)]


def record_key(record: dict[str, Any]) -> str:
    return f"{record['oz_nfz']}|{record['nip']}"


def apply_supplement(records: dict[str, dict[str, Any]], rows: list[dict[str, str]], targets: list[dict[str, Any]],
                     register: dict[str, pd.DataFrame]) -> None:
    """Poprawki z `rpwdl_uzupelnienie.csv`: rekord z innego dnia rejestru (STAN_NA) i notka na karcie (NOTKA)."""
    if unknown := [row["KLUCZ"] for row in rows if row["KLUCZ"] not in records]:
        raise SystemExit(f"rpwdl_uzupelnienie.csv: nieznany świadczeniodawca {', '.join(unknown)}")
    for day in sorted({row["STAN_NA"] for row in rows} - {""}):
        keys = {row["KLUCZ"] for row in rows if row["STAN_NA"] == day}
        for record in build_records([target for target in targets if record_key(target) in keys], register, day):
            if not record["registry_facilities"]:
                raise SystemExit(f"rpwdl_uzupelnienie.csv, {record_key(record)}: brak czynnych komórek w dniu {day}")
            records[record_key(record)] = {**record, "register_date": day}
    for row in rows:
        if row["NOTKA"]:
            records[row["KLUCZ"]]["register_note"] = row["NOTKA"]
    if wrong := [key for key, record in records.items() if record["geography_mode"] == "source_city_fallback"]:
        raise SystemExit(f"Profil RPWDL z budynkami z innego województwa: {', '.join(wrong)} — dopisz do scripts/rpwdl_uzupelnienie.csv")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--output", type=Path, default=OUT)
    args = parser.parse_args()
    if not (REGISTER / "komorki.csv").exists():
        print(f"Brak {REGISTER}: profile RPWDL bez zmian.")
        return
    day, targets, register = snapshot_date(REGISTER), load_targets(), read_register(REGISTER)
    records = {record_key(record): record for record in build_records(targets, register, day)}
    apply_supplement(records, read_supplement(), targets, register)
    payload={'version':18,'registry_schema_version':1,'rpwdl_snapshot_date':day,'grain':'NIP+OZ_NFZ source record containing inferred physical hospital facility profiles','facility_definition':'type1 ZOZ is search scope; explicit hospital-named organizational units are facility anchors; otherwise ZOZ-address/largest hospital site anchors; non-anchor clinic/department sites in same city+ZOZ attach to anchor; different cities remain separate; building-number variants at same street are collapsed','hospital_scope':'active VIII 4xxx cells assigned to facility','outpatient_scope':'active VIII 1xxx cells linked organizationally or by same physical site under same NIP','x_deduplication':'per facility; full CORE X preserved plus conservative core_x_supported (canonical VIII X + cell-name-supported extras + special-capacity-confirmed X + contextual one-day X)','core_definition':{'principle':'classical acute/inpatient bed structure relevant to hospital/JGP similarity','non_core_viii_categories':NON_CORE_VIII,'family_normalization':CORE_FAMILY_MAP,'core_x_rule':'full CORE X is preserved; similarity-ready core_x_supported accepts canonical VIII X inferred at >=80% prevalence across the whole active RPWDL snapshot, extra X when supported by the cell name or high-specificity special capacity (which confirms but never creates X), and clinical X from generic one-day VIII 4670/4671 because VIII/name do not encode specialty; one-day capacity remains separate from 24h beds','day_treatment_non_core_x':sorted(DAY_TREATMENT_NON_CORE_X),'core_x_supported_nursing_rule':'all RPWDL X fields whose medical-field name contains pielęgniarstwo are excluded from CORE X SUPPORTED; full RPWDL X data are retained'},'active_learning_policy':{'exclude_if':'no verified hospital profile OR verified >=2 material physical hospitals generating classical JGP under one NIP+OZ_NFZ','multi_hospital_exclude_keys':sorted([list(x) for x in MULTI_HOSPITAL_JGP_EXCLUDE])},'records':list(records.values())}
    with gzip.open(args.output, "wt", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, separators=(",", ":"))
    print(f"RPWDL profiles OK: {len(records)} providers, register of {day}, {args.output.stat().st_size / 1024 / 1024:.1f} MiB.")


if __name__ == "__main__":
    main()
