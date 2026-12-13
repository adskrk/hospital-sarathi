"""Quick feasibility/calibration smoke test (not a benchmark). Run inside the image:
docker run --rm -v "$PWD/tests:/t" sarathi-intent python /t/smoke_queries.py"""
import sys, time
sys.path.insert(0, "/app")
from engine import SemanticEngine

# (query, expected) expected: destination id | "clarify" | "unknown"
CASES = [
 ("मेरा हाथ फ्रैक्चर हुआ कहा जा", "orthopaedics"),
 ("My hand was broken, where should I reach?", "orthopaedics"),
 ("Heart related issues keliye kahan javu?", "cardiology"),
 ("Where can I find the heart doctor?", "cardiology"),
 ("Naaku gunde sambandhinchina problem undi", "cardiology"),
 ("my knee has been hurting since I fell off the stairs", "orthopaedics"),
 ("मेरी दादी को पैर में बहुत दर्द है और वो चल नहीं पा रही", "orthopaedics"),
 ("నాకు రెండు రోజులుగా తీవ్రమైన తలనొప్పి ఉంది", "neurology"),
 ("I keep getting terrible headaches and feel dizzy", "neurology"),
 ("mere bete ko tez bukhar hai", "paediatrics"),
 ("naaku kadupulo noppiga undi vantulu avutunnayi", "general-medicine"),
 ("I need to submit a urine sample", "blood-lab"),
 ("where do I take the prescription slip to get my tablets", "pharmacy"),
 ("my mother has a skin allergy with itching", "unknown"),
 ("my eyes are paining a lot", "unknown"),
 ("I need a dentist", "unknown"),
 ("Where is the cafeteria?", "unknown"),
 ("My friend is a heart surgeon", "unknown"),
 ("what is the weather today", "unknown"),
 ("kya aap mujhe ek chutkula suna sakte ho", "unknown"),
]

e = SemanticEngine()
t0 = time.time(); e.load(); print("load+embed KB: %.1fs ready=%s err=%s kb=%d" % (time.time()-t0, e.ready, e.error, len(e.kb_labels)))
if not e.ready: sys.exit(1)
lat=[]; ok=0; wrong_direct=0
for q, exp in CASES:
    t=time.time(); r=e.classify(q); lat.append(time.time()-t)
    got = r.get("destinationId") if r["decision"]=="route" else r["decision"]
    good = (got==exp) or (exp=="unknown" and r["decision"]=="unknown") or (exp=="clarify" and r["decision"]=="clarify")
    ok += good
    if r["decision"]=="route" and not good: wrong_direct+=1
    print(("OK  " if good else "XX  ")+f"{r['decision']:8s} {str(r.get('destinationId') or r.get('candidates') or r.get('reason')):22s} top={r['top'][0]['id']}:{r['top'][0]['score']} 2nd={r['top'][1]['id']}:{r['top'][1]['score']}  <- {q}")
lat.sort()
print(f"\ncorrect {ok}/{len(CASES)}  wrong-direct-routes {wrong_direct}  latency median {lat[len(lat)//2]*1000:.0f}ms max {lat[-1]*1000:.0f}ms")
