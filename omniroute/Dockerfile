FROM diegosouzapw/omniroute:latest

USER root

ENV PORT=7860 \
    DATA_DIR=/app/data \
    HF_HOME=/tmp/hf-cache \
    PYTHONUNBUFFERED=1 \
    SYNC_INTERVAL=300

RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 python3-pip ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && python3 -m pip install --no-cache-dir --break-system-packages "huggingface_hub>=0.23" \
    && mkdir -p /app/data \
    && chmod -R 777 /app/data

COPY entrypoint.sh /usr/local/bin/entrypoint.sh
COPY omniroute_sync.py /usr/local/bin/omniroute_sync.py

RUN chmod +x /usr/local/bin/entrypoint.sh /usr/local/bin/omniroute_sync.py

EXPOSE 7860

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
CMD ["node", "dev/run-standalone.mjs"]
