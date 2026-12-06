import {fileURLToPath} from 'node:url';
import path from 'node:path';
export function renderNginx({origin,port,key}){
 const url=new URL(origin);
 if(url.protocol!=='https:'||url.origin!==origin||url.username||url.password||!/^([a-z0-9-]+\.)+[a-z]{2,63}$/.test(url.hostname)||!Number.isInteger(port)||port<1024||port>65535||!/^[a-f0-9]{64}$/.test(key))throw Error('Configuración de Nginx inválida.');
const template="# managed-by-colegio-nuevo-mundo\nserver {\n    listen 80;\n    server_name @@DOMAIN@@;\n    location ^~ /.well-known/acme-challenge/ { root /var/www/colegio-acme; }\n    location / { return 301 https://$host$request_uri; }\n}\nserver {\n    listen 443 ssl;\n    server_name @@DOMAIN@@;\n    ssl_certificate /etc/letsencrypt/live/colegio-nuevo-mundo/fullchain.pem;\n    ssl_certificate_key /etc/letsencrypt/live/colegio-nuevo-mundo/privkey.pem;\n    ssl_protocols TLSv1.2 TLSv1.3;\n    client_max_body_size 100m;\n    proxy_read_timeout 130s;\n    add_header X-Content-Type-Options nosniff always;\n    location ~ ^/(admin(?:/|$)|api/editor/) {\n        auth_basic \"Administracion del colegio\";\n        auth_basic_user_file /etc/nginx/colegio-nuevo-mundo.htpasswd;\n        proxy_set_header Host $host;\n        proxy_set_header X-Colegio-Editor-Key \"@@KEY@@\";\n        proxy_pass http://127.0.0.1:@@PORT@@;\n    }\n    location / {\n        proxy_set_header Host $host;\n        proxy_set_header X-Colegio-Editor-Key \"\";\n        proxy_pass http://127.0.0.1:@@PORT@@;\n    }\n}\n";
 return template.replaceAll('@@DOMAIN@@',url.hostname).replaceAll('@@KEY@@',key).replaceAll('@@PORT@@',String(port));
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))process.stdout.write(renderNginx({origin:process.env.SITE_ORIGIN,port:Number(process.env.PORT),key:process.env.EDITOR_KEY}));

