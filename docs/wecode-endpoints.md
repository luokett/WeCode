# WeCode 线路（URL）规则

## 产品规则

- 默认连接 `https://icestream.cc.cd/v1`。
- `https://api.luonew.fun/v1` 始终保留在轮换名单内兜底：icestream 在国内
  直连会被重置，api 才是国内通的入口，网站下发的名单不能把兜底删掉。
- URL 名单受网站调节：软件定期（10 分钟）从站点 `GET /api/status` 读取
  `data.api_info`（New API 后台可编辑的线路列表，条目含 `url` 与 `route`），
  网站增删线路后软件无需发版即可跟随。合并顺序：icestream 第一，
  网站新增线路随后，api 兜底。
- 自动轮换：当前线路网络失败（连接重置/超时等）或返回网关错误
  （502/503/504/530）时，同一请求自动换下一条线路重发。成功过的线路
  粘住优先；失败线路冷却 60 秒，避免每个请求都先撞死线路。
- 用户主动取消的请求不轮换、不重发。
- 只对 WeCode 自有域名生效，用户自建 provider 不受影响。

## 状态所有者与接口

- 线路状态（名单、粘性、冷却）由 CLI adapter 层
  `apps/zcode-cli/packages/adapters/src/model/wecode-endpoint-rotation.ts`
  的 `WeCodeEndpointRotator` 独占，进程内有效，不落盘。
- 入口：`createWeCodeEndpointRotationFetch`，装配在
  `model-execution.ts` 的 `createProviderTransportFetch` 最外层，
  代理判定按轮换后的实际地址进行。
- 默认 provider 模板在 `config/provider/zcode-builtin.json` 的
  `luonew-api`，baseUrl 为 icestream。

## 网站侧配置

在 New API 后台的 api_info 中维护线路，例如：

```json
[
  { "url": "https://icestream.cc.cd", "route": "/v1", "description": "主线路" },
  { "url": "https://api.luonew.fun", "route": "/v1", "description": "备用线路" }
]
```

## 验收场景

1. icestream 连接被重置时，请求自动改走 api 并成功；后续请求直接走 api。
2. 网站 api_info 新增一条线路后，10 分钟内软件名单包含该线路。
3. 所有线路都失败时，抛出最后一条线路的错误，不无限重试。
4. 非 WeCode 域名的请求原样透传。
