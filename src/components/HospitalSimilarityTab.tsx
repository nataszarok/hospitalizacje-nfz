"use client";

import { ActionIcon } from "@mantine/core";
import { useEffect, useMemo, useState } from "react";
import type { EstimationMethod, HospitalPeerBenchmark, ProductOption } from "@/lib/types";
import {
  hospitalPeerBenchmarkFromDataset,
  loadStaticDataset,
  peekStaticDataset,
  type HospitalPeerSelectionEntry,
  type StaticDataset,
} from "@/lib/staticData";
import {
  JgpMortalityDifferenceTable,
  PeerComparisonCharts,
  displayHospitalName,
  loadJgpValuations,
  peekJgpValuations,
  nf,
  pct,
  pf,
  type JgpValuation,
  type PeerGrade,
  type PeerPair,
} from "./HospitalComparisonShared";
import { formatSigned as signed } from "@/lib/formatters";
import { peerPairsResource } from "@/lib/hospitalData";

type PeerPairsPayload={version:number;grades:PeerGrade[];excluded?:Record<string,string>;rows:PeerPair[]};
// Pary A/B: jeden plik na wizytę (`peerPairsResource`, też pobierany z wyprzedzeniem po najechaniu na link).
const loadPeerPairs=()=>peerPairsResource.load() as Promise<PeerPairsPayload>;
const peekPeerPairs=()=>peerPairsResource.peek() as PeerPairsPayload|null;

/** Wynik porównania szpitala z parami (wspólny dla pierwszego renderu z pamięci i dla pobrania). */
function comparisonResult(query:{hospitalKey:string;method:EstimationMethod;gradeScope:"A"|"AB";maxDistance:number;peerThreshold:number;queryKey:string;scopeKey:string},dataset:StaticDataset,pairsPayload:PeerPairsPayload,valuations:JgpValuation[]){
  const selection=newPeerSelection(pairsPayload.rows,query.hospitalKey,query.gradeScope,query.maxDistance,query.method);
  return {
    key:query.queryKey,scopeKey:query.scopeKey,peerPairs:pairsPayload.rows,valuations,
    benchmark:selection.size ? hospitalPeerBenchmarkFromDataset(dataset,query.hospitalKey,query.method,{},query.peerThreshold,selection) : null,
    error:null as string|null,
    excluded:pairsPayload.excluded?.[query.hospitalKey] ?? null,
  };
}

function newPeerSelection(rows:PeerPair[],hospitalKey:string,gradeScope:"A"|"AB",maxDistance:number,method:EstimationMethod){
  const out=new Map<string,HospitalPeerSelectionEntry>();
  for(const row of rows){
    const gradeAllowed=row.peer_grade_pred==="A" || (gradeScope==="AB" && row.peer_grade_pred==="B");
    if(!gradeAllowed || row.distance_score>maxDistance || (row.a!==hospitalKey && row.b!==hospitalKey)) continue;
    const targetIsA=row.a===hospitalKey;
    const peerKey=targetIsA?row.b:row.a;
    const targetHosp=method==="sim"
      ? (targetIsA?row.hospitalizations_sim_a:row.hospitalizations_sim_b)
      : (targetIsA?row.hospitalizations_min_a:row.hospitalizations_min_b);
    const peerHosp=method==="sim"
      ? (targetIsA?row.hospitalizations_sim_b:row.hospitalizations_sim_a)
      : (targetIsA?row.hospitalizations_min_b:row.hospitalizations_min_a);
    const targetDeaths=method==="sim"
      ? (targetIsA?row.deaths_sim_a:row.deaths_sim_b)
      : (targetIsA?row.deaths_min_a:row.deaths_min_b);
    const peerDeaths=method==="sim"
      ? (targetIsA?row.deaths_sim_b:row.deaths_sim_a)
      : (targetIsA?row.deaths_min_b:row.deaths_min_a);
    const targetBeds=targetIsA?row.core_beds_a:row.core_beds_b;
    const peerBeds=targetIsA?row.core_beds_b:row.core_beds_a;
    const targetTypes=targetIsA?row.core_types_a:row.core_types_b;
    const peerTypes=targetIsA?row.core_types_b:row.core_types_a;
    const targetOrg=targetIsA?row.core_x_supported_count_a:row.core_x_supported_count_b;
    const peerOrg=targetIsA?row.core_x_supported_count_b:row.core_x_supported_count_a;
    const targetClinics=targetIsA?row.clinics_a:row.clinics_b;
    const peerClinics=targetIsA?row.clinics_b:row.clinics_a;
    const targetJgp=targetIsA?row.jgp_gt10_a:row.jgp_gt10_b;
    const peerJgp=targetIsA?row.jgp_gt10_b:row.jgp_gt10_a;
    out.set(peerKey,{
      // Pole pozostaje tylko dla zgodności z istniejącym typem benchmarku. W UI nowej metody nie jest pokazywane.
      similarityPct:0,
      distanceScore:row.distance_score,
      peerGrade:row.peer_grade_pred,
      targetHospitalizations:targetHosp,peerHospitalizations:peerHosp,
      targetDeaths,peerDeaths,
      targetCoreBeds:targetBeds,peerCoreBeds:peerBeds,
      targetCoreTypes:targetTypes,peerCoreTypes:peerTypes,
      targetCoreXSupported:targetOrg,peerCoreXSupported:peerOrg,
      targetClinics,peerClinics,
      sharedCoreTypes:row.core_types_shared,
      sharedJgp:row.jgp_shared,targetJgp,peerJgp,
      coreTypeSetSimilarity:row.core_type_set_similarity,
      jgpSetSimilarity:row.jgp_set_similarity,
      jgpSharedVolumeSimilarity:row.jgp_shared_volume_similarity,
      bedCosineSimilarity:row.bed_cosine_similarity,
      bedWeightedJaccardSimilarity:row.bed_weighted_jaccard_similarity,
    });
  }
  return out;
}

const pairSideValue=(entry:{pair:PeerPair;targetIsA:boolean}|undefined,fieldA:keyof PeerPair,fieldB:keyof PeerPair,peerSide:boolean)=>{
  if(!entry) return 0;
  const useA=peerSide ? !entry.targetIsA : entry.targetIsA;
  return Number(entry.pair[useA ? fieldA : fieldB] ?? 0);
};


function PairBenchmarkPanel({ benchmark, hoveredPeerKey, onHoverPeer, method, gradeScope, maxDistance, peerPairs, hospitalKey }: {
  benchmark: HospitalPeerBenchmark;
  hoveredPeerKey: string | null;
  onHoverPeer: (key: string | null) => void;
  method: EstimationMethod;
  gradeScope:"A"|"AB";
  maxDistance:number;
  peerPairs:PeerPair[];
  hospitalKey:string;
}) {
  const [methodologyOpen,setMethodologyOpen]=useState(false);
  const [peerGroupOpen,setPeerGroupOpen]=useState(false);

  type PeerGroupSortKey=
    "name"|"grade"|"distance"|"hospitalizations"|"beds"|"coreTypes"|"sharedJgp"|"jgpFamilySimilarity";

  const [peerGroupSortKey,setPeerGroupSortKey]=useState<PeerGroupSortKey>("distance");
  const [peerGroupSortDir,setPeerGroupSortDir]=useState<"asc"|"desc">("asc");

  const rows = [
    { label:"Śmiertelność", selected:benchmark.selected.mortalityPct, median:benchmark.median.mortalityPct, fmt:pct, inverse:true },
    { label:"Hospitalizacje", selected:benchmark.selected.hospitalizations, median:benchmark.median.hospitalizations, fmt:(v:number)=>nf.format(v) },
    { label:"Przyjęcia nagłe", selected:benchmark.selected.urgentSharePct, median:benchmark.median.urgentSharePct, fmt:pct },
    { label:"Zabiegowe JGP *", selected:benchmark.selected.proceduralSharePct, median:benchmark.median.proceduralSharePct, fmt:pct },
  ];

  const pairByPeerKey=useMemo(()=>{
    const map=new Map<string,{pair:PeerPair;targetIsA:boolean}>();
    for(const pair of peerPairs){
      if(pair.a===hospitalKey) map.set(pair.b,{pair,targetIsA:true});
      else if(pair.b===hospitalKey) map.set(pair.a,{pair,targetIsA:false});
    }
    return map;
  },[peerPairs,hospitalKey]);

  const mainPairEntry=useMemo(()=>{
    for(const p of benchmark.peers){
      const entry=pairByPeerKey.get(p.key);
      if(entry) return entry;
    }
    return undefined;
  },[benchmark.peers,pairByPeerKey]);

  const mainModelStats=useMemo(()=>({
    hospitalizations:mainPairEntry
      ? pairSideValue(mainPairEntry,method==="sim"?"hospitalizations_sim_a":"hospitalizations_min_a",method==="sim"?"hospitalizations_sim_b":"hospitalizations_min_b",false)
      : Number(benchmark.selected.hospitalizations)||0,
    beds:mainPairEntry ? pairSideValue(mainPairEntry,"core_beds_a","core_beds_b",false) : Number(benchmark.selected.coreBeds)||0,
    coreTypes:mainPairEntry ? pairSideValue(mainPairEntry,"core_types_a","core_types_b",false) : Number(benchmark.selected.coreWards)||0,
    sharedJgpPct:mainPairEntry ? Math.max(0,Math.min(100,(1-Number(mainPairEntry.pair.d_jgp_set ?? 1))*100)) : 0,
    jgpFamilySimilarityPct:mainPairEntry ? Math.max(0,Math.min(100,(1-Number(mainPairEntry.pair.d_jgp_family_weighted_jaccard ?? 1))*100)) : 0,
  }),[mainPairEntry,method,benchmark.selected]);

  const peerGroupRows=useMemo(()=>benchmark.peers.map((p,index)=>{
    const entry=pairByPeerKey.get(p.key);
    return {
      key:p.key,
      originalIndex:index,
      name:displayHospitalName(p.providerName),
      city:p.city,
      voivodeship:p.voivodeship,
      grade:String(p.peerGrade ?? entry?.pair.peer_grade_pred ?? "—"),
      distance:p.distanceScore==null ? (entry?.pair.distance_score ?? null) : Number(p.distanceScore),
      hospitalizations:entry
        ? pairSideValue(entry,method==="sim"?"hospitalizations_sim_a":"hospitalizations_min_a",method==="sim"?"hospitalizations_sim_b":"hospitalizations_min_b",true)
        : Number(p.hospitalizations)||0,
      beds:entry ? pairSideValue(entry,"core_beds_a","core_beds_b",true) : Number(p.coreBeds)||0,
      coreTypes:entry ? pairSideValue(entry,"core_types_a","core_types_b",true) : Number(p.coreWards)||0,
      sharedJgpPct:entry ? Math.max(0,Math.min(100,(1-Number(entry.pair.d_jgp_set ?? 1))*100)) : 0,
      jgpFamilySimilarityPct:entry ? Math.max(0,Math.min(100,(1-Number(entry.pair.d_jgp_family_weighted_jaccard ?? 1))*100)) : 0,
    };
  }),[benchmark.peers,pairByPeerKey,method]);

  const sortedPeerGroupRows=useMemo(()=>{
    const value=(r:(typeof peerGroupRows)[number],key:PeerGroupSortKey):string|number=>{
      switch(key){
        case "name": return r.name;
        case "grade": return r.grade;
        case "distance": return r.distance ?? Number.POSITIVE_INFINITY;
        case "hospitalizations": return r.hospitalizations;
        case "beds": return r.beds;
        case "coreTypes": return r.coreTypes;
        case "sharedJgp": return r.sharedJgpPct;
        case "jgpFamilySimilarity": return r.jgpFamilySimilarityPct;
      }
    };
    return [...peerGroupRows].sort((a,b)=>{
      const av=value(a,peerGroupSortKey);
      const bv=value(b,peerGroupSortKey);
      let cmp=0;
      if(typeof av==="string" && typeof bv==="string") cmp=av.localeCompare(bv,"pl");
      else cmp=Number(av)-Number(bv);
      if(cmp===0) cmp=a.originalIndex-b.originalIndex;
      return peerGroupSortDir==="asc" ? cmp : -cmp;
    });
  },[peerGroupRows,peerGroupSortKey,peerGroupSortDir]);

  const sortPeerGroup=(key:PeerGroupSortKey)=>{
    if(peerGroupSortKey===key) setPeerGroupSortDir(v=>v==="asc"?"desc":"asc");
    else {
      setPeerGroupSortKey(key);
      setPeerGroupSortDir(key==="name" || key==="grade" ? "asc" : "desc");
    }
  };

  const renderPeerGroupHeader=(sortKey:PeerGroupSortKey,children:React.ReactNode,num=false,priority?:2|3)=>
    <th className={[num?"num":"",priority?`col-p${priority}`:""].filter(Boolean).join(" ")||undefined} aria-sort={peerGroupSortKey===sortKey?(peerGroupSortDir==="asc"?"ascending":"descending"):"none"}>
      <button
        type="button"
        className={`hospital-sort-header${peerGroupSortKey===sortKey?" is-active":""}`}
        onClick={()=>sortPeerGroup(sortKey)}
      >
        <span>{children}</span>
        <span className="hospital-sort-icon">{peerGroupSortKey===sortKey?(peerGroupSortDir==="asc"?"↑":"↓"):"↕"}</span>
      </button>
    </th>;

  return <section className="hospital-peer-section">
    <div className="hospital-peer-heading hospital-peer-heading-actions">
      <div>
        <span>Porównanie z podobnymi szpitalami (model par)</span>
        <div className="hospital-peer-title-with-info">
          <h3>Jak ten szpital wygląda na tle podobnych szpitali?</h3>
          <ActionIcon
            variant="subtle"
            color="gray"
            size="xs"
            radius="xl"
            aria-label="Jak wybieramy placówki porównawcze"
            onClick={()=>setMethodologyOpen(true)}
          >
            <span className="info-icon">?</span>
          </ActionIcon>
        </div>
      </div>

      <button
        type="button"
        className="hospital-peer-disclosure-button hospital-peer-group-open-button"
        aria-haspopup="dialog"
        aria-expanded={peerGroupOpen}
        onClick={()=>setPeerGroupOpen(true)}
      >
        <span>Grupa porównawcza</span>
        <b>{benchmark.peers.length}</b>
      </button>
    </div>

    <div className="hospital-benchmark-kpis hospital-metric-grid">
      {rows.map(r=>{
        const diff=r.selected-r.median;
        const diffText=r.label==="Hospitalizacje" ? `${diff>0?"+":diff<0?"−":""}${nf.format(Math.abs(diff))}` : signed(diff," pp");
        const diffClass=Math.abs(diff)<.05 ? "" : (r.inverse ? diff<0 : diff>0) ? " is-positive" : " is-negative";
        return <div className="hospital-benchmark-kpi" key={r.label}>
          <span>{r.label}</span>
          <strong>{r.fmt(r.selected)}</strong>
          <div><small>Mediana grupy</small><b>{r.fmt(r.median)}</b></div>
          <em className={diffClass}>{diffText}</em>
        </div>;
      })}
    </div>

    {peerGroupOpen ? <div className="hospital-methodology-backdrop" onMouseDown={()=>setPeerGroupOpen(false)}>
      <section
        className="hospital-peer-group-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="peer-group-title"
        onMouseDown={e=>e.stopPropagation()}
      >
        <div className="hospital-methodology-head hospital-peer-group-modal-head">
          <div>
            <span>Grupa porównawcza</span>
            <h3 id="peer-group-title">Ten szpital i grupa porównawcza</h3>
            <small>
              podobne szpitale: {benchmark.peers.length} · zakres {gradeScope==="A" ? "A" : "A + B"} · maks. dystans {pf.format(maxDistance)}
            </small>
          </div>
          <button type="button" onClick={()=>setPeerGroupOpen(false)} aria-label="Zamknij">×</button>
        </div>

        <div className="hospital-peer-group-table-wrap priority-table">
          <table className="hospital-peer-group-table">
            <thead>
              <tr>
                {/* Do 7 kolumn (DESIGN.md 7.1): klasa pary w drugiej linii nazwy, kolumny drugorzędne znikają w wąskim kontenerze. */}
                <th className="hospital-peer-group-provider-col">Placówka</th>
                {renderPeerGroupHeader("distance", "Dystans", true)}
                {renderPeerGroupHeader("hospitalizations", "Hospitalizacje", true)}
                {renderPeerGroupHeader("beds", "Łóżka główne", true, 2)}
                {renderPeerGroupHeader("coreTypes", "Główne oddziały", true, 3)}
                {renderPeerGroupHeader("sharedJgp", "Wspólne JGP", true, 2)}
                {renderPeerGroupHeader("jgpFamilySimilarity", "Podobieństwo rodzin JGP", true, 3)}
              </tr>
            </thead>

            <tbody className="hospital-peer-group-main-body">
              <tr className="hospital-peer-group-main-row">
                <td>
                  <div className="hospital-peer-group-provider">
                    <b>{displayHospitalName(benchmark.selected.providerName)}</b>
                    <small><span className="hospital-peer-group-main-badge">GŁÓWNA</span> Ten szpital · punkt odniesienia</small>
                  </div>
                </td>
                <td className="num">—</td>
                <td className="num">{nf.format(mainModelStats.hospitalizations)}</td>
                <td className="num col-p2">{nf.format(mainModelStats.beds)}</td>
                <td className="num col-p3">{nf.format(mainModelStats.coreTypes)}</td>
                <td className="num col-p2">{pf.format(mainModelStats.sharedJgpPct)}%</td>
                <td className="num col-p3">{pf.format(mainModelStats.jgpFamilySimilarityPct)}%</td>
              </tr>
            </tbody>

            <tbody>
              {sortedPeerGroupRows.map(p=><tr
                key={p.key}
                className={hoveredPeerKey===p.key ? "is-hovered" : undefined}
                onMouseEnter={()=>onHoverPeer(p.key)}
                onMouseLeave={()=>onHoverPeer(null)}
              >
                <td>
                  <div className="hospital-peer-group-provider">
                    <b>{p.name}</b>
                    <small><span className={`hospital-peer-grade hospital-peer-grade-${p.grade.toLowerCase()}`} title={`Klasa ${p.grade}`}>{p.grade}</span> {[p.city,p.voivodeship].filter(Boolean).join(" · ")}</small>
                  </div>
                </td>
                <td className="num">{p.distance==null?"—":pf.format(p.distance)}</td>
                <td className="num">{nf.format(p.hospitalizations)}</td>
                <td className="num col-p2">{nf.format(p.beds)}</td>
                <td className="num col-p3">{nf.format(p.coreTypes)}</td>
                <td className="num col-p2">{pf.format(p.sharedJgpPct)}%</td>
                <td className="num col-p3">{pf.format(p.jgpFamilySimilarityPct)}%</td>
              </tr>)}
            </tbody>
          </table>
        </div>
      </section>
    </div> : null}

{methodologyOpen ? <div className="hospital-methodology-backdrop" onMouseDown={()=>setMethodologyOpen(false)}>
      <section className="hospital-methodology-modal hospital-pair-methodology-modal" role="dialog" aria-modal="true" aria-labelledby="pair-methodology-title" onMouseDown={e=>e.stopPropagation()}>
        <div className="hospital-methodology-head">
          <div><span>Metodologia</span><h3 id="pair-methodology-title">Jak wybieramy placówki porównawcze?</h3></div>
          <button type="button" onClick={()=>setMethodologyOpen(false)} aria-label="Zamknij">×</button>
        </div>

        <div className="hospital-pair-methodology-current">
          <span>Aktualny zakres</span><b>{gradeScope==="A" ? "Tylko A" : "A + B"}</b><small>Maksymalny dystans: {pf.format(maxDistance)}</small>
        </div>

        <p className="hospital-methodology-lead">Model porównuje analizowany szpital z innymi placówkami na podstawie ich skali i profilu działalności. Uwzględnia m.in. liczbę hospitalizacji, zakres i wolumen JGP, strukturę rodzin JGP, liczbę i strukturę łóżek na głównych oddziałach, dziedziny głównych oddziałów, leczenie dzienne, działalność ambulatoryjną oraz udział przyjęć nagłych.</p>

        <div className="hospital-methodology-note"><b>Jak powstaje wynik odległości?</b><p>Dla każdej cechy model wylicza <strong>różnicę między placówkami</strong>. Wartość 0 oznacza brak różnicy. Im większa wartość, tym większa rozbieżność. Różnice są skalowane i łączone w końcowy <strong>wynik odległości</strong>. Im niższy wynik, tym bardziej podobne są szpitale. Model jest monotoniczny: większa różnica w danej cesze nie może zwiększyć podobieństwa.</p></div>

        <div className="hospital-methodology-note"><b>Co oznaczają klasy A, B i N?</b>
          <div className="hospital-pair-methodology-grades">
            <div><strong>A</strong><span>najbardziej podobne</span></div>
            <div><strong>B</strong><span>podobne, ale z większymi różnicami</span></div>
            <div><strong>N</strong><span>niepodobne</span></div>
          </div>
          <p>Granice pomiędzy klasami A, B i N zostały wyuczone na ręcznie ocenionych parach szpitali. Domyślnie grupę tworzą pary klasy <strong>A</strong>. Suwakiem możesz rozszerzyć ją o pary klasy <strong>B</strong>. Pary klasy <strong>N</strong> nie są włączane do grupy porównawczej.</p>
        </div>

        <div className="hospital-methodology-note"><b>Jak działa filtr w tej zakładce?</b><p>Suwak <strong>Podobieństwo par</strong> w panelu bocznym ustawia <strong>maksymalny dystans</strong>. Domyślnie stoi na granicy klasy <strong>A</strong>: grupę tworzą wszystkie pary A. Przesunięcie w lewo zawęża grupę do najbardziej podobnych par A. Przesunięcie w prawo za granicę A dołącza pary klasy <strong>B</strong> do wybranego dystansu.</p></div>

        <div className="hospital-methodology-note"><b>Jak interpretować procenty?</b><p>Wskaźniki podobieństwa prezentowane przy poszczególnych cechach służą do łatwiejszej interpretacji. Nie są statystycznym prawdopodobieństwem. O klasie A, B lub N decyduje modelowy <strong>wynik odległości</strong> i wyuczone progi.</p></div>
      </section>
    </div> : null}

  </section>;
}

export function HospitalSimilarityTab({
  hospitalKey,
  method,
  products,
  gradeScope="A",
  maxDistance=10.01,
  peerThreshold=70,
}:{
  hospitalKey:string;
  method:EstimationMethod;
  products:ProductOption[];
  gradeScope?:"A"|"AB";
  maxDistance?:number;
  peerThreshold?:number;
}){
  const queryKey=JSON.stringify([hospitalKey,method,gradeScope,maxDistance,peerThreshold]);
  // Zmiana zakresu par (suwak) nie czyści widoku: do czasu przeliczenia zostaje poprzedni wynik
  // tego samego szpitala i metody. Zmiana szpitala lub metody pokazuje ładowanie.
  const scopeKey=JSON.stringify([hospitalKey,method]);
  const query={hospitalKey,method,gradeScope,maxDistance,peerThreshold,queryKey,scopeKey};
  // Pliki już w pamięci (pobrane z wyprzedzeniem): porównanie w pierwszym renderze, bez „Ładowanie…”.
  const [result,setResult]=useState<{
    key:string;scopeKey:string;benchmark:HospitalPeerBenchmark|null;peerPairs:PeerPair[];
    valuations:JgpValuation[];error:string|null;excluded?:string|null;
  }|null>(()=>{
    const dataset=peekStaticDataset(), pairs=peekPeerPairs(), valuations=peekJgpValuations();
    return hospitalKey && dataset && pairs && valuations ? comparisonResult(query,dataset,pairs,valuations) : null;
  });
  const [hoveredPeerKey,setHoveredPeerKey]=useState<string|null>(null);
  const currentResult=result?.key===queryKey || (result?.scopeKey===scopeKey && !result.error) ? result : null;
  const updating=Boolean(currentResult && currentResult.key!==queryKey);
  const benchmark=currentResult?.benchmark ?? null;
  const peerPairs=currentResult?.peerPairs ?? [];
  const error=currentResult?.error ?? null;
  const loading=Boolean(hospitalKey && !currentResult);

  useEffect(()=>{
    if(!hospitalKey) return;
    let cancelled=false;
    void Promise.all([loadStaticDataset(),loadPeerPairs(),loadJgpValuations()])
      .then(([dataset,pairsPayload,jgpValuations])=>{
        if(cancelled) return;
        setResult((current)=>current?.key===queryKey && !current.error ? current : comparisonResult({hospitalKey,method,gradeScope,maxDistance,peerThreshold,queryKey,scopeKey},dataset,pairsPayload,jgpValuations));
      })
      .catch((e)=>{
        if(cancelled) return;
        setResult({
          key:queryKey,scopeKey,peerPairs:[],valuations:[],benchmark:null,
          error:e instanceof Error ? e.message : "Błąd nowej metody porównawczej.",
        });
      });
    return()=>{cancelled=true;};
  },[hospitalKey,method,gradeScope,maxDistance,peerThreshold,queryKey,scopeKey]);

  const valuationByJgp=useMemo(
    ()=>new Map((currentResult?.valuations ?? []).map(x=>[x.kod_jgp,x])),
    [currentResult?.valuations]
  );

  if(loading) return <div className="hospital-empty">Ładowanie analizy porównawczej…</div>;
  if(error) return <div className="alert">{error}</div>;
  if(!benchmark?.peers.length) return <div className="hospital-empty">{currentResult?.excluded ?? "Dla tej placówki nie znaleziono par spełniających aktualne kryteria."}</div>;

  return <div className={`hospital-comparison-subtab${updating ? " is-updating" : ""}`} aria-busy={updating}>
    <PairBenchmarkPanel
      benchmark={benchmark}
      hoveredPeerKey={hoveredPeerKey}
      onHoverPeer={setHoveredPeerKey}
      method={method}
      gradeScope={gradeScope}
      maxDistance={maxDistance}
      peerPairs={peerPairs}
      hospitalKey={hospitalKey}
    />
    <PeerComparisonCharts
      benchmark={benchmark}
      hoveredPeerKey={hoveredPeerKey}
      onHoverPeer={setHoveredPeerKey}
      products={products}
      valuationByJgp={valuationByJgp}
      pairMode
      peerPairs={peerPairs}
      hospitalKey={hospitalKey}
    />
    <JgpMortalityDifferenceTable
      benchmark={benchmark}
      products={products}
      valuationByJgp={valuationByJgp}
      pairMode
    />
  </div>;
}
