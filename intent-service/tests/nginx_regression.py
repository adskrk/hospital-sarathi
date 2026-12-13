"""Regression checks against the REAL running stack (docker compose up) through nginx.
Run: python -I intent-service/tests/nginx_regression.py [base_url]   (exit 1 on any failure)"""
import json, sys, urllib.request
sys.stdout.reconfigure(encoding="utf-8")
BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8080"

def classify(q, lang="en"):
    req = urllib.request.Request(BASE + "/api/intent/classify",
        json.dumps({"text": q, "language": lang}).encode(), {"Content-Type": "application/json"})
    return json.load(urllib.request.urlopen(req, timeout=5))

NOT_ROUTED = ["I have a broken heart.", "My heart is broken.", "You broke my heart.", "I am heartbroken.",
    "This is a broken-heart story.", "My friend is a heart surgeon.", "Where is the cafeteria?"]
ROUTES = {
    "I have heart pain.": "cardiology", "I need to get my heart checked.": "cardiology",
    "I have a heart-related medical problem.": "cardiology",
    "हार्ट की समस्या है कहाँ जाना चाहिए": "cardiology",
    "हार्ट रिलेटेड इश्यूस के लिए कहा जाऊं?": "cardiology",
    "Heart related issues keliye kahan javu?": "cardiology",
    "నాకు గుండె పరీక్ష చేసుకోవాలి. ఎక్కడికి వెళ్లాలి.": "cardiology", "హార్ట్ చెకప్ చేయించుకోవాలి. Where should I go?": "cardiology",
    "I have a broken arm": "orthopaedics", "मेरा हाथ फ्रैक्चर हुआ कहा जा": "orthopaedics",
}
fails = 0
for q in NOT_ROUTED:
    d = classify(q); ok = d["decision"] == "unknown"; fails += not ok
    print("OK  " if ok else "FAIL", d["decision"], d.get("reason"), "<-", q)
for q, exp in ROUTES.items():
    d = classify(q); ok = d["decision"] == "route" and d.get("destinationId") == exp; fails += not ok
    print("OK  " if ok else "FAIL", d["decision"], d.get("destinationId"), "<-", q)
print("failures:", fails); sys.exit(1 if fails else 0)
