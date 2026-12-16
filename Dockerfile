FROM nginx:alpine
ENV PORT=8080
COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY index.html manifest.json icon.svg sw.js /usr/share/nginx/html/
