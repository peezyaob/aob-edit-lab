# AOB Edit Lab render worker (cloud). Same code runs on the Mac with run_mac.sh.
FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
      ffmpeg blender curl fonts-dejavu-core libgl1 libegl1 libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
RUN ./fetch_models.sh
ENTRYPOINT ["python", "-m", "aob_worker"]
