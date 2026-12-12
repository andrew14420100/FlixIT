FROM python:3.12-slim-bookworm
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --uid 10001 trailer
WORKDIR /app
COPY auto_trailer.py trailer_worker.py ./
USER 10001
CMD ["python", "-u", "trailer_worker.py"]
