import {test} from 'node:test';
import assert from 'node:assert/strict';
import {renderNginx} from '../deploy/nginx-config.mjs';
test('genera un vhost independiente con editor protegido y backend privado',()=>{
 const config=renderNginx({origin:'https://colegio.example',port:14874,key:'f'.repeat(64)});
 assert.match(config,/server_name colegio\.example/);assert.match(config,/auth_basic_user_file/);assert.match(config,/proxy_pass http:\/\/127\.0\.0\.1:14874/);
 assert.match(config,/X-Colegio-Editor-Key ""/);assert.match(config,/api\/editor/);assert.ok(config.endsWith('\n'));assert.doesNotMatch(config,/\\n/);assert.doesNotMatch(config,/25565|19132|pterodactyl|mariadb/i);
});
test('rechaza inyección en dominio, clave o puerto',()=>{
 const good={origin:'https://colegio.example',port:14874,key:'f'.repeat(64)};
 for(const bad of [{origin:'https://colegio.example/otra'},{origin:'http://colegio.example'},{origin:'https://usuario:clave@colegio.example'},{port:80},{key:'x"; include /etc/passwd;'}])assert.throws(()=>renderNginx({...good,...bad}));
});
