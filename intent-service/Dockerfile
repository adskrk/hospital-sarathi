FROM python:3.12-slim

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    MODEL_DIR=/opt/model

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# One-time model download at image build. Runtime is fully offline.
COPY download_model.py .
RUN python download_model.py

ENV HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1

COPY engine.py app.py kb.json ./

EXPOSE 8000

CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8000"]
