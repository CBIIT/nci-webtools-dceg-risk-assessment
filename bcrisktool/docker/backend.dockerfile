# The minimal image uses microdnf, which does not need the system Python 3.9
# that the full image's dnf depends on, so the image ships Python 3.13 only.
FROM public.ecr.aws/amazonlinux/amazonlinux:2023-minimal

# Accept build arguments
ARG LAST_UPDATED
ARG RELEASE_VERSION

# Set them as environment variables
ENV LAST_UPDATED=$LAST_UPDATED
ENV RELEASE_VERSION=$RELEASE_VERSION

RUN microdnf -y upgrade \
 && microdnf -y install --setopt=install_weak_deps=0 \
    gcc-c++ \
    glibc-langpack-en \
    httpd-devel \
    libffi-devel \
    make \
    openssl-devel \
    python3.13 \
    python3.13-devel \
    python3.13-pip \
    shadow-utils \
 && microdnf clean all

RUN mkdir -p /app/server /app/client

COPY bcrisktool/server/requirements.txt /app/server/requirements.txt

RUN python3.13 -m pip install --no-cache-dir --upgrade --ignore-installed pip wheel \
 && python3.13 -m pip install --no-cache-dir -r /app/server/requirements.txt \
 && python3.13 -m pip uninstall -y pip \
 && microdnf -y remove python3.13-pip \
 && microdnf clean all

# Fail the build if anything pulled the system Python 3.9 back in
RUN test ! -e /usr/bin/python3.9

COPY bcrisktool/server /app/server

COPY bcrisktool/client /app/client

COPY rat-commons /app/client/rat-commons

RUN chown -R apache:apache /app

CMD mod_wsgi-express start-server /app/server/bcrisktool.wsgi \
    --user apache \
    --group apache \
    --port 80 \
    --max-clients 3000 \
    --socket-timeout 900 \
    --queue-timeout 900 \
    --shutdown-timeout 900 \
    --graceful-timeout 900 \
    --connect-timeout 900 \
    --request-timeout 900 \
    --keep-alive-timeout 60 \
    --compress-responses \
    --log-to-terminal \
    --access-log \
    --access-log-format "%h %{X-Forwarded-For}i %l %u %t \"%r\" %>s %b \"%{Referer}i\" \"%{User-Agent}i\"" combined \
    --document-root /app/client \
    --working-directory /app/server \
    --include-file /app/server/wsgi-httpd.conf
