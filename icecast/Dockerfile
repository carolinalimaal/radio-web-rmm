FROM alpine:3.20
RUN apk add --no-cache icecast
COPY icecast.xml.tpl /etc/icecast/icecast.xml.tpl
COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh
EXPOSE 8000
CMD ["/entrypoint.sh"]
