FROM ubuntu:22.04
RUN apt-get update -q && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends gcc libc6-dev libucl-dev python3 && rm -rf /var/lib/apt/lists/*
COPY nrv_unpack.c /tmp/nrv_unpack.c
RUN gcc -O2 -Wall -Wextra -Werror /tmp/nrv_unpack.c -lucl -o /usr/local/bin/nrv-unpack
COPY decompress.py /opt/decompress.py
ENTRYPOINT ["python3", "/opt/decompress.py"]
