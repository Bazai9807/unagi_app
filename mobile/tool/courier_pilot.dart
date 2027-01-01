import 'dart:convert';
import 'dart:io';
import 'package:unagi_pilot/courier/shift.dart';

Future<void> main() async {
  final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 8787);
  stdout.writeln('Диспетчерская http://127.0.0.1:8787/');
  await serve(server);
}

Future<void> serve(HttpServer server) async {
  var state = pilot();
  await for (final req in server) {
    final res = req.response;
    try {
      if (req.headers.host != '127.0.0.1' ||
          (req.headers.value('origin') ?? 'http://127.0.0.1:8787') !=
              'http://127.0.0.1:8787') {
        res.statusCode = 403;
      } else if (req.method == 'GET' && req.uri.path == '/') {
        res.headers.contentType = ContentType.html;
        res.write(html);
      } else if (req.method == 'GET' && req.uri.path == '/tracking') {
        final id = int.tryParse(req.uri.queryParameters['id'] ?? '');
        final j = jobs(state).where((v) => v['id'] == id).firstOrNull;
        if (j == null) {
          res.statusCode = 404;
        } else {
          final int step = j['stage'];
          final stops = jobs(state)
              .takeWhile((v) => v != j)
              .where((v) => active(v) && v['stage'] < 6)
              .length;
          final status = step == 8
              ? 'Возврат в ресторан'
              : step >= 6
              ? 'Доставлен'
              : step >= 4
              ? 'Курьер прибыл'
              : step == 3
              ? 'В пути · перед вами доставок $stops'
              : step == 2
              ? 'Курьер забрал заказ'
              : step == 1
              ? 'Курьер назначен'
              : 'Ищем курьера';
          res.headers.contentType = ContentType.html;
          res.write(
            '''<!doctype html><html lang="ru"><meta charset="utf-8"><meta http-equiv="refresh" content="5"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Заказ № $id</title><body style="font:18px system-ui;padding:8%;color:#161920"><b style="color:#c94d00">UNAGI · ДЕМО</b><h1>Заказ № $id</h1><h2>$status</h2>Координаты недоступны</body></html>''',
          );
        }
      } else if (req.method == 'POST' &&
          ['/pilot', '/desk'].contains(req.uri.path) &&
          req.headers.contentType?.mimeType == 'application/json') {
        final Data d = jsonDecode(
          await utf8.decoder
              .bind(req)
              .join()
              .timeout(const Duration(seconds: 3)),
        );
        if (d['op'] != '') {
          try {
            if (d['rev'] != state['rev']) throw StateError('stale');
            state = change(
              jsonDecode(jsonEncode(state)),
              d['op'],
              id: d['id'] ?? 0,
              value: d['value'] ?? 0,
              note: d['note'] ?? '',
              dispatcher: req.uri.path == '/desk',
            );
          } on StateError {
            res.statusCode = 409;
          }
        }
        res.headers.contentType = ContentType.json;
        res.write(jsonEncode(state));
      } else {
        res.statusCode = 404;
      }
    } catch (_) {
      res.statusCode = 400;
    } finally {
      await res.close();
    }
  }
}

const html =
    r'''<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>UNAGI · Диспетчерская</title>
<style>body{background:#f4f4f6;color:#161920;font:16px system-ui;max-width:800px;margin:32px auto;padding:16px}article{background:white;border-radius:22px;padding:20px;margin:12px 0}button{border:none;background:#c94d00;color:white;border-radius:22px;padding:12px;margin:10px 6px 0 0;cursor:pointer}small{color:#c94d00;font-weight:bold}</style>
<small>UNAGI / ДЕМО · АРБАТ</small><h1>Диспетчерская</h1><div id="info"></div><main></main>
<script>
let rev=-1,busy=false;
const root=document.querySelector('main');
function row(text,ops=[],id=0){
const a=document.createElement('article');a.textContent=text;
if(ops.length)a.append(document.createElement('br'));
for(const op of ops){const b=document.createElement('button');b.textContent=op;b.onclick=()=>sync(op,id);a.append(b)}
if(id){const link=document.createElement('a');link.href='/tracking?id='+id;link.textContent=' Вид клиента';link.target='_blank';a.append(link)}root.append(a)}
async function sync(op='',id=0){
if(busy)return;busy=true;
try{
const r=await fetch('/desk',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({rev,op,id})});
const s=await r.json();document.querySelector('#info').textContent=r.ok?'':'Действие отклонено. Проверьте смену и лимит заказов.';
rev=s.rev;root.replaceChildren();
row('Александр · '+(!s.start?'Вне смены':s.pause?'Перерыв':'На смене')+' · На руках '+s.cash+' ₽');
if(s.pending)row('Сдача '+s.pending+' ₽',['Подтвердить сдачу','Отклонить сдачу']);
for(const j of s.jobs)row('№ '+j.id+' · '+j.address+' · '+['Свободен','Назначен','У курьера','В пути','Прибыл','Оплачен','Доставлен','Закрыт','Возвращён'][j.stage]+' · '+j.issue,j.qr?['Банк подтвердил','Банк отклонил']:j.issue?(j.stage<5?['Продолжить','Принять возврат']:['Продолжить']):!j.stage&&s.start&&!s.pause?['Назначить']:[],j.id);
for(const e of s.events)row(e)
}catch{document.querySelector('#info').textContent='Нет связи'}finally{busy=false}}
sync();setInterval(()=>sync(),3000);
</script></html>''';
