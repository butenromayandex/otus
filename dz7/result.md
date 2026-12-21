→ Регистрация пользователя 1
  POST http://arch.homework/auth/register  
  201 Created ★ 102ms time ★ 427B↑ 347B↓ size ★ 9↑ 6↓ headers ★ 0 cookies
  ┌ ↑ raw ★ 135B
  │ {
  │   "email": "user1-1797612292621-2mwspt@example.com",
  │   "password": "Pw-1797612292621-2mwspt",
  │   "name": "Name-1797612292621-2mwspt"
  │ }
  └ 
  ┌ ↓ application/json ★ text ★ json ★ utf8 ★ 129B
  │ {"id":"5e90a8c2-f6f7-48dd-a258-4fd325d99a6a","email":"user1-1797612292621-2mwspt@example.com","name":"Name-1797612
  │ 292621-2mwspt"}
  └
  prepare   wait   dns-lookup   tcp-handshake   transfer-start   download   process   total 
  5ms       4ms    2ms          276µs           88ms             5ms        119µs     106ms 

  ✓  status 201
  ✓  user 1 created

→ Профиль пользователя 1 без логина
  GET http://arch.homework/profile/5e90a8c2-f6f7-48dd-a258-4fd325d99a6a  
  401 Unauthorized ★ 3ms time ★ 269B↑ 248B↓ size ★ 7↑ 6↓ headers ★ 0 cookies
  ┌ ↓ application/json ★ text ★ json ★ utf8 ★ 26B
  │ {"message":"unauthorized"}
  └
  prepare   wait    dns-lookup   tcp-handshake   transfer-start   download   process   total 
  522µs     339µs   (cache)      (cache)         1ms              747µs      36µs      3ms   

  ✓  status 401

→ Изменение профиля пользователя 1 без логина
  PATCH http://arch.homework/profile/5e90a8c2-f6f7-48dd-a258-4fd325d99a6a  
  401 Unauthorized ★ 3ms time ★ 368B↑ 248B↓ size ★ 9↑ 6↓ headers ★ 0 cookies
  ┌ ↑ raw ★ 45B
  │ {
  │   "name": "Name-1797612292621-2mwspt-upd"
  │ }
  └ 
  ┌ ↓ application/json ★ text ★ json ★ utf8 ★ 26B
  │ {"message":"unauthorized"}
  └
  prepare   wait    dns-lookup   tcp-handshake   transfer-start   download   process   total 
  261µs     149µs   (cache)      (cache)         1ms              395µs      21µs      2ms   

  ✓  status 401

→ Вход пользователя 1
  POST http://arch.homework/auth/login  
  200 OK ★ 67ms time ★ 384B↑ 545B↓ size ★ 9↑ 6↓ headers ★ 0 cookies
  ┌ ↑ raw ★ 96B
  │ {
  │   "email": "user1-1797612292621-2mwspt@example.com",
  │   "password": "Pw-1797612292621-2mwspt"
  │ }
  └ 
  ┌ ↓ application/json ★ text ★ json ★ utf8 ★ 331B
  │ {"accessToken":"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiI1ZTkwYThjMi1mNmY3LTQ4ZGQtYTI1OC00ZmQzMjVkOTlhNmEiL
  │ CJlbWFpbCI6InVzZXIxLTE3OTc2MTIyOTI2MjEtMm13c3B0QGV4YW1wbGUuY29tIiwiaWF0IjoxNzk3NjEyMjkyLCJleHAiOjE3OTc2MTU4OTIsImp
  │ 0aSI6IjBiNDJlZWZjLTFmZDMtNDNhOC05YTg5LTZhZDRmZDM5YjZiOCJ9.2FL5mvUdh8ovmZwPZbSh-mvCBMN2ZGE5o5L36re-9-s"}
  └
  prepare   wait    dns-lookup   tcp-handshake   transfer-start   download   process   total 
  252µs     133µs   (cache)      (cache)         65ms             382µs      22µs      66ms  

  ✓  status 200
  ✓  token issued

→ Изменение профиля пользователя 1
  PATCH http://arch.homework/profile/5e90a8c2-f6f7-48dd-a258-4fd325d99a6a  
  200 OK ★ 5ms time ★ 705B↑ 346B↓ size ★ 10↑ 6↓ headers ★ 0 cookies
  ┌ ↑ raw ★ 45B
  │ {
  │   "name": "Name-1797612292621-2mwspt-upd"
  │ }
  └ 
  ┌ ↓ application/json ★ text ★ json ★ utf8 ★ 133B
  │ {"id":"5e90a8c2-f6f7-48dd-a258-4fd325d99a6a","email":"user1-1797612292621-2mwspt@example.com","name":"Name-1797612
  │ 292621-2mwspt-upd"}
  └
  prepare   wait    dns-lookup   tcp-handshake   transfer-start   download   process   total 
  263µs     127µs   (cache)      (cache)         4ms              450µs      27µs      4ms   

  ✓  status 200
  ✓  name updated

→ Профиль пользователя 1 изменился
  GET http://arch.homework/profile/5e90a8c2-f6f7-48dd-a258-4fd325d99a6a  
  200 OK ★ 4ms time ★ 606B↑ 346B↓ size ★ 8↑ 6↓ headers ★ 0 cookies
  ┌ ↓ application/json ★ text ★ json ★ utf8 ★ 133B
  │ {"id":"5e90a8c2-f6f7-48dd-a258-4fd325d99a6a","email":"user1-1797612292621-2mwspt@example.com","name":"Name-1797612
  │ 292621-2mwspt-upd"}
  └
  prepare   wait    dns-lookup   tcp-handshake   transfer-start   download   process   total 
  320µs     163µs   (cache)      (cache)         2ms              340µs      22µs      3ms   

  ✓  status 200
  ✓  profile matches update

→ Выход пользователя 1
  POST http://arch.homework/auth/logout  
  204 No Content ★ 3ms time ★ 593B↑ 111B↓ size ★ 9↑ 3↓ headers ★ 0 cookies
  ↓ text/plain ★ text ★ plain ★ utf8

  prepare   wait    dns-lookup   tcp-handshake   transfer-start   download   process   total 
  245µs     144µs   (cache)      (cache)         1ms              300µs      21µs      2ms   

  ✓  status 204

→ Профиль пользователя 1 после выхода
  GET http://arch.homework/profile/5e90a8c2-f6f7-48dd-a258-4fd325d99a6a  
  401 Unauthorized ★ 2ms time ★ 606B↑ 248B↓ size ★ 8↑ 6↓ headers ★ 0 cookies
  ┌ ↓ application/json ★ text ★ json ★ utf8 ★ 26B
  │ {"message":"unauthorized"}
  └
  prepare   wait    dns-lookup   tcp-handshake   transfer-start   download   process   total 
  218µs     133µs   (cache)      (cache)         1ms              192µs      17µs      2ms   

  ✓  status 401

→ Регистрация пользователя 2
  POST http://arch.homework/auth/register  
  201 Created ★ 63ms time ★ 427B↑ 347B↓ size ★ 9↑ 6↓ headers ★ 0 cookies
  ┌ ↑ raw ★ 135B
  │ {
  │   "email": "user2-1797612292915-hrko7m@example.com",
  │   "password": "Pw-1797612292915-hrko7m",
  │   "name": "Name-1797612292915-hrko7m"
  │ }
  └ 
  ┌ ↓ application/json ★ text ★ json ★ utf8 ★ 129B
  │ {"id":"416678c4-4530-49b0-90b1-9b60e51c2c73","email":"user2-1797612292915-hrko7m@example.com","name":"Name-1797612
  │ 292915-hrko7m"}
  └
  prepare   wait    dns-lookup   tcp-handshake   transfer-start   download   process   total 
  315µs     156µs   (cache)      (cache)         62ms             389µs      17µs      62ms  

  ✓  status 201
  ✓  user 2 created

→ Вход пользователя 2
  POST http://arch.homework/auth/login  
  200 OK ★ 62ms time ★ 384B↑ 545B↓ size ★ 9↑ 6↓ headers ★ 0 cookies
  ┌ ↑ raw ★ 96B
  │ {
  │   "email": "user2-1797612292915-hrko7m@example.com",
  │   "password": "Pw-1797612292915-hrko7m"
  │ }
  └ 
  ┌ ↓ application/json ★ text ★ json ★ utf8 ★ 331B
  │ {"accessToken":"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiI0MTY2NzhjNC00NTMwLTQ5YjAtOTBiMS05YjYwZTUxYzJjNzMiL
  │ CJlbWFpbCI6InVzZXIyLTE3OTc2MTIyOTI5MTUtaHJrbzdtQGV4YW1wbGUuY29tIiwiaWF0IjoxNzk3NjEyMjkzLCJleHAiOjE3OTc2MTU4OTMsImp
  │ 0aSI6ImFkMDUwZjJjLWYwMWUtNGRmNy1iYjdiLTU4NmFhMTkwYjA2MyJ9.w2V5p-vNbz0EVSzUB2cZD6HVmLI5o4KHBvFoa7YqivA"}
  └
  prepare   wait    dns-lookup   tcp-handshake   transfer-start   download   process   total 
  326µs     164µs   (cache)      (cache)         61ms             384µs      30µs      62ms  

  ✓  status 200
  ✓  token issued

→ Пользователь 2 не читает профиль пользователя 1
  GET http://arch.homework/profile/5e90a8c2-f6f7-48dd-a258-4fd325d99a6a  
  403 Forbidden ★ 3ms time ★ 606B↑ 242B↓ size ★ 8↑ 6↓ headers ★ 0 cookies
  ┌ ↓ application/json ★ text ★ json ★ utf8 ★ 23B
  │ {"message":"forbidden"}
  └
  prepare   wait    dns-lookup   tcp-handshake   transfer-start   download   process   total 
  231µs     125µs   (cache)      (cache)         1ms              372µs      27µs      2ms   

  ✓  status 403

→ Пользователь 2 не меняет профиль пользователя 1
  PATCH http://arch.homework/profile/5e90a8c2-f6f7-48dd-a258-4fd325d99a6a  
  403 Forbidden ★ 3ms time ★ 705B↑ 242B↓ size ★ 10↑ 6↓ headers ★ 0 cookies
  ┌ ↑ raw ★ 45B
  │ {
  │   "name": "Name-1797612292915-hrko7m-try"
  │ }
  └ 
  ┌ ↓ application/json ★ text ★ json ★ utf8 ★ 23B
  │ {"message":"forbidden"}
  └
  prepare   wait    dns-lookup   tcp-handshake   transfer-start   download   process   total 
  278µs     133µs   (cache)      (cache)         1ms              302µs      18µs      2ms   

  ✓  status 403

┌─────────────────────────┬───────────────────┬───────────────────┐
│                         │          executed │            failed │
├─────────────────────────┼───────────────────┼───────────────────┤
│              iterations │                 1 │                 0 │
├─────────────────────────┼───────────────────┼───────────────────┤
│                requests │                12 │                 0 │
├─────────────────────────┼───────────────────┼───────────────────┤
│            test-scripts │                12 │                 0 │
├─────────────────────────┼───────────────────┼───────────────────┤
│      prerequest-scripts │                 2 │                 0 │
├─────────────────────────┼───────────────────┼───────────────────┤
│              assertions │                18 │                 0 │
├─────────────────────────┴───────────────────┴───────────────────┤
│ total run duration: 472ms                                       │
├─────────────────────────────────────────────────────────────────┤
│ total data received: 1.31kB (approx)                            │
├─────────────────────────────────────────────────────────────────┤
│ average response time: 26ms [min: 2ms, max: 102ms, s.d.: 34ms]  │
├─────────────────────────────────────────────────────────────────┤
│ average DNS lookup time: 2ms [min: 2ms, max: 2ms, s.d.: 0µs]    │
├─────────────────────────────────────────────────────────────────┤
│ average first byte time: 24ms [min: 1ms, max: 88ms, s.d.: 32ms] │