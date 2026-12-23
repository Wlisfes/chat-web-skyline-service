# Skyline 部署变更记录

## 2026-12-23：限制容器 CPU 与内存

- 影响机器：`chat-home-server`，Compose 项目 `chat-web-service`。
- 关联版本：仅部署配置变更，业务镜像和 `package.json` 版本不变。
- 变更内容：`deploy/compose.yml` 为 `chat-web-skyline-service` 增加 `mem_limit: 512m`、`memswap_limit: 512m`、`cpus: '0.50'`，限制容器 CPU 和内存峰值，并将交换空间上限与物理内存上限设为一致。
- 机器侧操作：已同步 `/opt/chat-web-skyline-service/compose.yml`，并通过 `docker update` 将相同限制即时应用到运行中的容器，无需重启或重建。
- GitHub Actions 同步：更新 `.github/workflows/deployment-files.b64` 中的 `compose.yml` 快照，确保流水线发布同一组资源限制。
- 验证命令：`docker inspect chat-web-skyline-service` 的 `HostConfig.NanoCpus`、`Memory`、`MemorySwap` 与 Compose 一致；容器健康状态为 `healthy`，`/health/live` 返回 200。
- 回滚方法：删除上述三项资源限制并同步部署目录，执行 `docker compose -f /opt/chat-web-skyline-service/compose.yml up -d --no-deps` 重建容器。

## 2026-12-06：Garage 默认存储桶改为 web

- 影响机器：`chat-home-server`。
- 变更内容：Garage 默认存储桶由 `chat` 改为实际全局别名 `web`。Nacos `garage.bucket` 仍优先于代码默认值。
- 机器侧操作：Nacos `chat-web-skyline-service.yaml` 的 `garage.bucket` 已改为 `web`。无需修改 `.env`。
- 验证命令：`node --test test/garage.test.cjs`。部署后对象接口读写 `web` 桶。
- 回滚方法：把 Nacos `garage.bucket` 改回原值并重启 Skyline。已有对象保留。

## 2026-11-19：操作日志改为入口入队，Hooks 消费入库

- 影响机器：`chat-home-server`。
- 变更内容：`@RequirePermissions` 第二个参数开启 `logger` 的接口，在响应完成后由共享拦截器把操作日志发到 `chat.skyline.logger.exchange`；Hooks 消费后写入 `tb_skyline_logger`。Skyline 不再直接写库，也不再提供日志上报接口。
- 依赖：`@wlisfes/chat-web-base-schema@1.7.42`，RabbitMQ 虚拟主机 `/chat-sms`。
- 机器侧操作：Nacos `chat-web-skyline-service.yaml` 必须增加 `rabbitmq` 节点（vhost `/chat-sms`，凭据与 Hooks 一致），否则服务启动失败；部署脚本会在缺少该节点时从同环境 Hooks 配置复制。部署时 apply-schema 自动执行 `20261119113000__tb_skyline_logger__create.sql`。
- 验证命令：操作一次已开启日志的接口（如编辑菜单），再查 `SELECT * FROM tb_skyline_logger ORDER BY created_time DESC LIMIT 1`；入队失败可查 `chat.skyline.logger.dead`。
- 回滚方法：回退本服务与 Hooks 镜像，Nacos 中的 `rabbitmq` 节点可保留。

## 2026-11-14：删除废弃的定时任务表

- 影响机器：`chat-home-server`。
- 变更内容：删除已迁出的 `tb_skyline_datetask_system`、`tb_skyline_datetask_log`。Schema 迁移在表不存在时不再补建唯一索引，避免下次发布失败。
- 验证命令：`SHOW TABLES LIKE 'tb_skyline_datetask%'` 无结果；管理端系统任务页仍可列表、启停和查看执行日志。
- 回滚方法：按 Schema 变更文件中的回滚说明重建旧表；历史执行日志无法从 Task 库回填。

## 2026-11-03：接入 Garage 对象存储 API

- 影响机器：`chat-home-server`。
- 变更内容：Skyline 新增 `deploy/garage` 对象存储接口，通过 S3 path-style 调用 Garage，客户端使用 @aws-sdk/client-s3。支持列出、查询、删除、小文件上传，以及面向浏览器的上传和下载预签名。文件字节不经过业务 Gateway。
- 权限：`chat:deploy:garage`。超级管理员仍可访问。
- 机器侧操作：Nacos `chat-web-skyline-service.yaml` 已增加 `garage` 节点。密钥只保存在 Nacos，不写入仓库。当前运行中的 Skyline 镜像尚未包含本次代码，需要部署后接口才会生效。
- 验证命令：`node --test test/garage.test.cjs`。
- 回滚方法：回退本服务镜像，并从 Nacos 删除 `garage` 节点。不影响 Garage 已有对象。

## 2026-10-24：支持 SRM 号段枚举

- 影响机器：`chat-home-server`。
- 变更内容：升级 `@wlisfes/chat-web-base-schema` 到 1.7.6，新增枚举编码 `CHUNK_SRM_NUMBER_RANGE`（号段码，200 项，主键 1024320-1024519），修复管理端请求该枚举时返回“枚举类型编码格式错误”。
- 依赖：`@wlisfes/chat-web-base-schema@1.7.6`。
- 机器侧操作：部署时 apply-schema 自动执行 `20261024120000__tb_skyline_chunk__srm_number_range.sql`。无需修改 `.env` 与 Nacos。
- 验证命令：`yarn test`；登录后 `POST /api/skyline/deploy/chunk/option/column` 传 `types: ["CHUNK_SRM_NUMBER_RANGE"]` 返回号段选项。
- 回滚方法：回退本服务镜像；按 SQL 文件头部说明删除枚举数据。


## 2026-10-21：新增按区号和 MCC 解析国家/地区的 Feign

- 影响机器：`chat-home-server`。
- 变更内容：新增内部接口 `POST /feign/skyline/country/column/code/resolve`，按国际区号和 MCC 批量返回国家/地区主键和名称。单次最多 100 组，不存在的组合直接忽略。
- 依赖：`@wlisfes/chat-web-base-schema` `1.6.106`。
- 机器侧操作：无需修改 `.env` 与 Nacos。
- 验证命令：`yarn test`。
- 回滚方法：回退本服务镜像；已有 `tb_skyline_country` 数据不受影响。

## 2026-10-20：国家/地区基础数据从 Finance 迁入

- 影响机器：`chat-home-server`。
- 变更内容：新增 `tb_skyline_country` 及国家/地区管理接口 `GET /deploy/country/enums`、`POST /deploy/country/column`、`POST /deploy/country/status/update`、`POST /deploy/country/select`，权限码沿用 `chat:finance:base:country`、`chat:finance:base:country:update`；新增 Feign `POST /feign/skyline/country/column/resolve`（单次最多 100 个）与 `POST /feign/skyline/country/resolve`，供 Finance、SRM 按 `countryKeyId` 查询国际区号、MCC 和名称。
- 依赖：新版 `@wlisfes/chat-web-base-schema`（含 `20261020120000__tb_skyline_country__create_from_finance.sql`）；需先于 Finance、SRM 上线。
- 机器侧操作：部署时执行 Schema 增量，按原 `key_id` 写入 137 条国家/地区数据；无需修改 `.env` 与 Nacos。
- 验证命令：`yarn test`；部署后管理端“国家/地区管理”列表、启停正常，`SELECT COUNT(*) FROM tb_skyline_country` 为 137。
- 回滚方法：回退本服务镜像；`tb_skyline_country` 可保留，Finance 旧表 `tb_finance_country` 未删除。


## 2026-10-12：定时任务迁出到 Task 服务

- 影响机器：`chat-home-server`。
- 变更内容：删除本服务的调度器、执行器和执行日志写入；系统任务管理接口（`/deploy/datetask/*`）路由和权限码不变，改为通过 `/feign/task` 调用 `chat-web-task-service`；新增 `GET /deploy/datetask/log/resolve` 供手动触发后轮询结果。任务状态改为 `enable`/`disable`，执行日志改为 Task 服务的执行记录。
- 依赖：新版 `@wlisfes/chat-web-base-schema`；`chat-web-task-service` 先于本服务上线，并完成任务数据迁移；管理端同步发布。
- 机器侧操作：Nacos 配置补充 `gateway.feign.task_timeout: 15000`。
- 验证命令：管理端“系统任务管理”页面列表、启停、改 Cron、手动触发、执行日志均正常；本服务日志不再出现“系统任务调度器已加载”。
- 回滚方法：回退本服务镜像即可恢复本地调度；旧表 `tb_skyline_datetask_system`、`tb_skyline_datetask_log` 仍保留，确认稳定后再删除。

## 2026-10-11：迁入 Account 账号、组织、角色和菜单能力

- 影响机器：`chat-home-server`。
- 变更内容：从 Account 复制一份账号（`deploy/user`）、组织（`deploy/organization`）、角色（`deploy/role`）、菜单（`deploy/sheet`）管理接口，接口方法统一为 `httpBaseSkyline*`；新增 Feign `/feign/skyline/user/column/resolve`、`/feign/skyline/user/resolve`。账号岗位、职级枚举改为本服务内直接读取，不再走 Feign；枚举字典、定时任务的操作人还原从 Account Feign 切换为 Skyline 账号 Feign（`FeignClientSkylineManager` / `appendSkylineUserOptions` / `SKYLINE_SYSTEM_UID`）。Account 服务保持在线，调用方切换前两套服务并行。
- 新增表：`tb_skyline_user`、`tb_skyline_organization`、`tb_skyline_organization_closure`、`tb_skyline_user_organization`、`tb_skyline_sheet`、`tb_skyline_role`（含 `super_admin` 种子）、`tb_skyline_user_role`、`tb_skyline_role_sheet`、`tb_skyline_role_data_scope`、`tb_skyline_role_data_scope_organization`、`tb_skyline_user_chunk`（原 `tb_account_chunk`，`link_name` 前缀改为 `tb_skyline_user.`）。
- 依赖：`@wlisfes/chat-web-base-schema@1.6.84`。
- 机器侧操作：部署时 apply-schema 自动执行 `20261011100000` 至 `20261011100010` 共 11 个建表 SQL（`CREATE TABLE IF NOT EXISTS`，可重复执行）。表数据需在建表后单独从 `chat-web-account` 复制到 `chat-web-skyline`，主键保持不变，`tb_account_chunk.link_name` 的 `tb_account_user.` 前缀转换为 `tb_skyline_user.`；复制后逐表核对行数。
- 验证命令：`GET https://chat.lisfes.cn/api/skyline/health/live` 返回 `{"status":"UP"}`；使用服务间凭据 `POST https://chat-web.lisfes.cn/feign/skyline/user/column/resolve` 返回账号摘要，`/feign/skyline/user/resolve` 查询不存在的 UID 返回 404「账号不存在」；登录后 `POST /api/skyline/deploy/user/column` 返回与 Account 一致的账号分页数据。
- 回滚方法：回退 Skyline 镜像；新增表不被旧镜像使用，可保留，或确认无调用后手动删除。Account 服务未下线，调用方无需回滚。

## 2026-10-10：新增系统联系方式枚举

- 影响机器：`chat-home-server`。
- 变更内容：升级 `@wlisfes/chat-web-base-schema` 到 1.6.80，新增枚举编码 `CHUNK_SYSTEM_COMMON_CONTACT_TYPE`（联系方式，14 项，主键 1024188-1024201），修复管理端请求该枚举时返回“枚举类型编码格式错误”。
- 依赖：`@wlisfes/chat-web-base-schema@1.6.80`。
- 机器侧操作：部署时 apply-schema 自动执行 `20261009100000__tb_skyline_chunk__seed_contact_type.sql`（可重复执行；生产库此前已执行，本次显示 skipped）。
- 验证命令：登录后 `POST /api/skyline/deploy/chunk/option/column` 传 `types: ["CHUNK_SYSTEM_COMMON_CONTACT_TYPE"]` 返回 14 个选项。
- 回滚方法：回退 Skyline 镜像；按 SQL 文件头部说明删除枚举数据。

## 2026-09-28：定时任务记录操作人与执行触发方式

- 影响机器：`chat-home-server`。
- 关联版本：`@wlisfes/chat-web-base-schema@1.6.65`。
- 变更内容：`tb_skyline_datetask_system` 新增 `create_by`、`modify_by`；`tb_skyline_datetask_log` 新增 `trigger_type`、`create_by`、`modify_by`。启用/停用、修改 Cron 记录修改人，手动触发记录为 `manual` 并写入触发人，任务列表与执行日志通过 Account Feign 还原操作人。
- 机器侧操作：部署脚本启动前执行 `apply-schema-bootstrap`，自动应用 `20260928180000`、`20260928190000` 两个增量 SQL；测试库已提前执行。
- 验证命令：Gateway `GET /api/skyline/health` 返回 `status=UP`；`/api/skyline/deploy/datetask/column` 返回 `modifyByOptions`。
- 回滚方法：增量 DDL 不随镜像回滚，新列均有默认值，旧镜像可直接运行；如需删除列，执行 SQL 文件头部的反向 DDL。

## 2026-09-18：单测改回 Account 的 test/<module>.test.cjs 规则

- 影响机器：无运行时端口、Nacos 或数据库变更。
- 变更内容：移除 Jest、`*.spec.ts` 和 e2e 测试运行时分支；`yarn test` / `yarn test:full` 改为 `yarn build && node --test test/*.test.cjs`。`AppModule` 始终加载业务模块，不再因 `NODE_ENV=test` 跳过数据库和任务调度。
- 机器侧操作：无。
- 验证命令：`yarn format:check && yarn typecheck && yarn test:full`。
- 回滚方法：恢复 Jest 依赖和 `*.spec.ts` 测试文件。

## 2026-09-17：P0 事故记录，同机禁止注册 WireGuard 地址

- 影响机器：`chat-home-server`。
- 事故级别：P0。强制 `NACOS_REGISTER_IP=10.66.0.2` 后，同机 Gateway 访问 `10.66.0.2:5040` 超时，`/api/skyline/health/live` 业务 503。
- 根因：Docker Desktop 不把 `0.0.0.0:5040` 映射到 WG 网卡；当时 Windows `CDPSvc` 还占用过 `0.0.0.0:5040`。
- 正确处置：生产不设置 `NACOS_REGISTER_IP`，注册容器网卡 IP；公网走 Nginx `80/443` → Gateway。`CDPSvc` 保持 Stopped/Manual，不要禁用。
- 禁止项：不要把 `10.66.0.2` 写回 Skyline；不要用 `10.66.0.2:5040` 通不通判断健康；不要改 CRM。
- 验证命令：Gateway 与公网 `GET /api/skyline/health/live` 返回 `{"status":"UP"}`；容器 `NACOS_REGISTER_IP` 为空。
- 跨服务主记录：Gateway `deploy/RUNBOOK.md`。

## 2026-09-17：停止强制注册不可达的跨主机地址

- 影响机器：`chat-home-server`。
- 变更内容：部署不再默认写入 `NACOS_REGISTER_IP=10.66.0.2`。未显式配置 GitHub variable 时从 `.env` 删除该项，服务自动探测容器网卡 IP，供同机 Gateway 访问。Gateway 健康检查会打印 HTTP status/body，并把 HTTP 200 + 业务 503 视为失败；若设置了 `NACOS_REGISTER_IP`，`deploy.sh` 会从 Gateway 探测该地址:5040。
- 机器侧操作：生产 `.env` 已删除 `NACOS_REGISTER_IP` 并重建容器。跨主机 `10.66.0.2:5040` 仍受 Windows `CDPSvc` 占用 5040 与 Docker Desktop 端口映射限制。
- 验证命令：Gateway `GET /api/skyline/health/live` 返回 `{"status":"UP"}`。
- 回滚方法：若必须跨主机访问，需先解决宿主机 5040 占用后再配置可达的 `NACOS_REGISTER_IP`。

## 2026-09-16：统一跨主机 Nacos 注册地址和服务端口

- 影响机器：`chat-home-server`、本地 WireGuard Gateway。
- 变更内容：部署时强制维护 `NACOS_REGISTER_IP`，默认使用 `10.66.0.2`；Skyline 容器发布 `5040` 到宿主机，使云端和本地 Gateway 都能访问 Nacos 注册实例。
- 机器侧操作：部署后确认 Nacos 中 Skyline 实例为 `10.66.0.2:5040`，并以管理员运行 Gateway 仓库的 WireGuard 防火墙脚本。
- 验证命令：检查 `docker ps` 端口、`Test-NetConnection 10.66.0.2 -Port 5040` 和 Gateway `/api/skyline/health/live`。
- 回滚方法：回退本次镜像和部署文件，恢复原有 Nacos 注册地址及 Compose 端口映射。

## 2026-09-09：生产 Nacos 切换为云端域名

- 影响机器：`chat-home-server`。
- 关联版本：当前部署配置变更。
- 变更内容：生产服务使用 `chat-web-nacos.lisfes.cn:8848` 访问云端 Nacos，绕过不稳定的 WireGuard 地址 `10.66.0.1:8848`；Nacos 配置内容和命名空间不变。
- 机器侧操作：更新部署目录 `.env` 的 `NACOS_SERVER`，重建 Skyline 容器并确认健康检查通过。
- 验证命令：检查 `/health`、Nacos 配置加载日志和 `docker ps` 健康状态。
- 回滚方法：将 `NACOS_SERVER` 恢复为原生产地址并使用当前镜像重新执行 `docker compose up -d`。

## 2026-09-07：按目标服务拆分 Skyline Feign 地址

- 影响机器：Home（`chat-home-server`）。
- 关联版本：待发布 Skyline 完整 Git SHA；共享包需包含独立目标地址键。
- 变更内容：Skyline Finance Feign 客户端直接读取 `feign.chat-web-finance.url/timeout`；删除 Skyline Nacos 生产和 development 配置中的 Gateway、Account、CRM 未使用节点。
- 机器侧操作：更新对应 Nacos Data ID，保留 Finance 地址、超时和 `feign.service_token`，再发布 Skyline 镜像。
- 验证命令：`yarn format:check && yarn typecheck && yarn test:full`；部署后检查 `/health/live` 和汇率同步任务。
- 回滚方法：恢复上一完整 Git SHA，并按备份恢复旧 Feign 节点。

## 2026-09-07：扩展汇率任务 Feign 重试窗口

- 影响机器：`chat-home-server`。
- 变更内容：Finance 增加 Frankfurter 外部请求重试后，Skyline Nacos `feign.gateway.timeout` 从 `15000` 调整为 `30000` 毫秒，为完整重试窗口留出时间；其他配置、参数值和注释保持不变。
- 验证结果：重新部署后，任务描述已同步，手动触发链路需确认返回 Finance 的同步结果且执行日志为成功。
- 回滚方法：如需回滚，将 Skyline Nacos `feign.gateway.timeout` 恢复为 `15000`，并回退到上一完整 Git SHA。

## 2026-09-06：Skyline 汇率任务收敛为调度触发

- 影响机器：`chat-home-server`。
- 关联版本：`@wlisfes/chat-web-base-schema@1.6.3`。
- 变更内容：删除 Skyline 中的 Frankfurter 请求、解析、过滤和分批传输逻辑；任务只携带 `feign.service_token` 调用一次 Finance `/feign/finance/currency/exchange/sync`，且不发送业务请求体。服务启动时同步内置任务的系统元数据和职责描述，但保留管理员调整的 Cron、启停状态与执行时间。
- 机器侧操作：Skyline Nacos 无需增加或修改 Frankfurter 配置；确认现有 `feign.service_token` 与 Finance 一致，并使用 `feign.gateway.timeout: 15000` 支持外部汇率请求耗时。
- 验证命令：`yarn format:check && yarn typecheck && yarn test:full`；部署后手动触发汇率任务并确认返回 Finance 的同步结果。
- 回滚方法：恢复上一完整 Git SHA 与共享包版本；数据库和 Nacos 配置不回滚。

## 2026-09-05：统一 Feign 经 Gateway 转发并隔离用户鉴权

- 影响机器：`chat-home-server`。
- 关联版本：待发布 `@wlisfes/chat-web-base-schema@1.6.2`。
- 变更内容：Skyline 的 Finance Feign 客户端统一读取 `feign.gateway.url/timeout`；Gateway `/feign/**` 只按服务路由转发，不调用 Auth 的用户令牌内省；汇率任务无论自动调度还是手动触发都只携带 `feign.service_token`。
- 机器侧操作：在 Skyline Nacos 保留 `feign.service_token`，新增或确认 `feign.gateway.url` 与 `feign.gateway.timeout`；删除逐服务 `feign.chat-web-*` 地址前先确认新镜像已切换，保留原注释和其他配置。
- 验证命令：`yarn format:check && yarn typecheck && yarn build && yarn test:unit`；部署后验证 `/api/skyline/deploy/datetask/column` 和汇率同步任务。
- 回滚方法：恢复上一完整 Git SHA 与共享包版本，并恢复调用方所需的逐服务地址；数据库、服务凭据和 Gateway 路由不回滚。

## 2026-09-05：修复 Skyline Feign 配置导致的业务接口 502

- 影响机器：`chat-home-server`。
- 关联版本：`@wlisfes/chat-web-base-schema@1.6.1`。
- 变更内容：Skyline 升级共享包并让 Finance 客户端读取 Nacos `feign.chat-web-finance.url/timeout`；部署校验脚本同步校验当前实际的 Account、Finance、CRM Feign 节点，避免旧客户端读取不存在的 `feign.gateway.url` 后把 `/auth/token/introspect` 错误返回为 502。
- 机器侧操作：不修改 Nacos 现有值或注释；发布新镜像后确认容器加载共享包 `1.6.1`，再验证系统任务分页和 Skyline 健康接口。
- 验证命令：`yarn format:check`、`yarn typecheck`、`yarn test:full`；部署后使用带 Bearer Token 的 `/api/skyline/deploy/datetask/column` 验证响应不再为 `Cannot GET /auth/token/introspect`。
- 回滚方法：恢复上一完整 Git SHA 与共享包 `1.6.0`，同时恢复旧客户端配置前先确认 Nacos 已提供对应字段；业务数据和 Nacos 内容不回滚。

## 2026-09-05：Nacos 配置项收敛到网关

- 影响机器：`chat-home-server`。
- 关联版本：共享包 `@wlisfes/chat-web-base-schema@1.6.0`。
- 变更内容：新增 `feign.gateway.url`、`feign.gateway.timeout` 和 `gateway.principal.secret`；删除 `feign.chat-web-*` 逐服务地址。部署前的 Nacos 校验脚本已同步更新，缺失新字段时直接中止部署。
- 机器侧操作：按本仓库 `deploy/RUNBOOK.md` 的「Nacos 配置清单」增删字段；`gateway.principal.secret` 必须与网关及其他业务服务使用同一个值。
- 验证命令：`yarn format:check && yarn test && yarn build`；部署日志中确认 Nacos 配置校验通过。
- 回滚方法：恢复上一版镜像与共享包版本，并把 `feign.chat-web-*` 字段改回 Nacos。

## 2026-09-05：适配鉴权服务拆分并修复汇率同步路径

- 影响机器：`chat-home-server`。
- 关联版本：共享包升级到 `@wlisfes/chat-web-base-schema@1.5.2`。
- 变更内容：
    - 令牌校验改由新增的 `chat-web-auth-service` 承担，Skyline 代码无需改动。
    - 财务客户端重命名为 `FeignClientFinanceManager`，并修复此前被错误加上 `/feign` 前缀导致汇率同步请求 404 的问题，路径恢复为 `/currency/exchange/sync`。
- 机器侧操作：在 Nacos `chat-web-skyline-service.yaml` 新增 `feign.chat-web-auth.url`（`http://chat-web-auth-service:5050`）与 `feign.chat-web-auth.timeout`（`3000`）；确认 `feign.service_token` 与财务、鉴权服务一致。必须先部署鉴权服务。
- 验证命令：`yarn format:check && yarn typecheck && yarn test`；部署后手动触发一次汇率同步任务并确认财务侧写入成功。
- 回滚方法：恢复上一版完整 Git SHA 并回退共享包依赖；Nacos 新增字段可保留。

## 2026-09-04：兼容历史 Nacos 字段且禁止配置回写

- 影响范围：Skyline 本地启动与 `chat-home-server` 部署镜像。
- 变更内容：汇率任务兼容 Nacos 历史 `security.serviceToken`、`SKYLINE_FRANKFURTER_URL` 和 `FRANKFURTER_TIMEOUT_MS`，并优先使用当前嵌套键；部署校验继续只读，不创建、覆盖或回写 Nacos；恢复环境示例中的注册开关、权重字段和中文注释。
- 机器侧操作：无需重命名或重排 Nacos 字段，继续使用现有人工配置。
- 验证命令：执行 `yarn build`、`yarn typecheck` 和 `yarn test:unit`。

## 2026-09-04：升级共享基础包并统一 Nacos 数据库与 Feign 配置

- 影响范围：Skyline 本地启动与 `chat-home-server` 部署镜像。
- 变更内容：升级 `@wlisfes/chat-web-base-schema` 至 `1.4.25`，使用共享 `FeignClientFinance` 并直接读取 Nacos 嵌套配置；数据库运行时仅在内存中兼容历史 `name` 字段，不修改 Nacos；示例 `.env` 仅保留 Node/Nacos 启动参数。
- 验证命令：执行 `yarn build`、`yarn typecheck` 和 `yarn test:unit`，启动后检查 `/health/live`、`/health` 与 Swagger。

## 2026-09-03：本地 Nacos 客户端端口冲突自动避让

- `yarn dev`、`yarn start` 和 `yarn start:debug` 启动前优先检测默认端口 `7777`；检测到占用时自动随机选择本机可用端口并注入 `NODE_CLUSTER_CLIENT_PORT`。
- 该端口仅用于 Node 客户端进程协调，不属于 Nacos 业务配置；生产 Docker 部署保持默认行为。

## 2026-09-03：修复本地 MySQL 地址覆盖与部署 Schema 权限失败

- 影响范围：Skyline 本地开发与 `chat-home-server` 发布流水线。
- 本地修复：确认 `cluster-client` 默认使用 7777；仅在本机残留进程导致端口冲突时临时设置 `NODE_CLUSTER_CLIENT_PORT`，不作为常规环境变量。数据库地址、账号、密码和库名统一由 Nacos 提供。
- 部署修复：新增 `dist/cli/apply-schema-bootstrap.js`，使用 Nacos 数据库管理员连接创建仅授权 Skyline 数据库的临时迁移账号，调用原 Schema 迁移逻辑后立即删除，避免 `root` 等全局权限账号触发隔离校验失败。
- 验证：执行格式检查、TypeScript 类型检查、Nest 构建和 67 项单元测试；本地 `yarn dev` 已进入监听与任务加载流程。
- 回滚：恢复上一版完整 SHA 和部署脚本；数据库迁移台账与已执行结构不回滚。

## 2026-09-03：适配嵌套 Feign 配置并改为只读校验 Nacos

- 影响机器：`chat-home-server`。
- 关联版本：Skyline 本次完整 Git SHA 镜像。
- 变更内容：启动时将 Nacos `feign.chat-web-*.url/timeout` 映射为共享客户端兼容键，汇率任务凭据读取 `feign.service_token`；部署前脚本仅校验已有 Data ID，不再回写或补齐人工配置。
- 机器侧操作：确认 Skyline Nacos 已配置 `server.port`、`database.chat-web-skyline`、`feign.service_token` 及 Account/Finance/CRM Feign 节点；`.env` 仅保留 Nacos 启动参数。
- 验证命令：执行 `yarn build`、`yarn tsc -p tsconfig.json --noEmit`；部署后检查 `/health/live`、汇率同步 Feign 调用和 Nacos 注册状态。
- 回滚方法：恢复上一版 Skyline 镜像和脚本；Nacos 配置与汇率数据不回滚。

## 2026-09-03：修复 mysql2 依赖安装完整性校验

- 影响范围：Skyline `chat-home-server` 发布流水线；运行时配置和数据库结构不变。
- 关联版本：Skyline 完整 Git SHA 镜像构建。
- 变更内容：锁定 `mysql2@3.23.3` 使用官方 npm tarball，修正被截断一位的 SHA-1 URL 片段，并保留与上游元数据一致的 SHA-512 完整性校验。
- 机器侧操作：无需修改主机 `.env`、Nacos 或数据库。
- 验证：执行 `yarn format:check && yarn typecheck && yarn build && yarn test:unit`，并重新运行发布流水线依赖安装、容器健康和 Gateway 端点检查。
- 回滚：恢复上一版 Skyline 完整 Git SHA；无需回滚数据库迁移。

## 2026-09-03：增加部署前 Skyline Nacos 配置校准

- 影响范围：Skyline `chat-home-server` 部署流水线和对应 Nacos Data ID；不修改其他服务。
- 变更内容：新增 `deploy/bootstrap-nacos-config.cjs`，在切换容器前读取并校准已有配置，固定 `server.port: 5040`，补齐 Finance/Frankfurter 非敏感默认项，并校验 `database.chat-web-skyline` 与 `security.serviceToken`。
- 安全边界：脚本不创建数据库、数据库账号或服务 Token，不把配置正文、密码和 Token 输出到 Runner 日志；服务间凭据必须预先配置在 Nacos，不接受主机 `.env` 覆盖。
- 失败处理：Data ID 不存在、数据库节点不完整或缺少服务间凭据时在部署前失败，当前容器不会切换；补齐 Nacos 配置后重新运行流水线。
- 验证：执行 `yarn format:check && yarn typecheck && yarn test:full`，并在部署后按本手册执行 Nacos、Schema、容器和 Gateway 健康检查。

## 2026-09-02：新增系统任务与每日汇率同步

- 影响范围：Skyline 服务本身及其 `chat-home-server` 数据库；Finance 通过既有 Feign 同步接口接收汇率。
- 变更内容：新增系统任务管理接口和 `tb_skyline_datetask_system` 实体接入；服务启动时幂等初始化每日汇率任务，支持启停、Cron 调整、手动触发和最近执行日志查询。调度器调用 Frankfurter 获取 USD 基准汇率，再调用 Finance `/currency/exchange/sync` 写入财务汇率表。
- 配置：数据库节点使用 Nacos `database.chat-web-skyline`；自动调度所需内部 Bearer 凭据使用 Nacos `feign.service_token`，真实令牌不得提交。
- 数据库：新增 `dist/cli/apply-schema.js` 增量迁移命令，部署脚本在切换容器前自动执行 `@wlisfes/chat-web-base-schema` 发布包中的 Skyline Schema SQL，并用 `tb_skyline_schema_migration` 保存校验和；TypeORM 保持 `synchronize: false`，服务不会在启动时自动改表。
- 验证：执行 `yarn format:check && yarn typecheck && yarn test:full && yarn build`；部署后验证容器 `/health/live`、Gateway `/api/skyline/deploy/datetask/column` 及手动触发结果。
- 回滚：回滚 Skyline 完整 SHA；数据库增量 SQL 为不可逆结构版本，按 Schema 迁移工具记录处理，不手工删除任务表。

## 2026-08-31：拆分快速单测与完整校验

- 影响范围：Skyline 本地测试命令与 GitHub Actions 验证阶段；部署机器运行参数不变。
- 关联版本：服务版本 `0.0.1`。
- 变更内容：`yarn test` 改为快速单测，新增 `yarn test:unit`；完整单测、E2E 和构建使用 `yarn test:full`，流水线改用完整命令。
- 机器侧操作：无需额外操作。
- 验证命令：`yarn test:unit`、`yarn test:full`。
- 回滚方法：恢复本次变更前的 `package.json` 与 Workflow 文件。

## 2026-08-31：升级共享基础包并统一本地依赖认证

- 影响范围：Skyline 本地开发与后续部署构建。
- 关联版本：`@wlisfes/chat-web-base-schema@1.4.18`。
- 变更内容：Skyline 升级共享基础包，依赖安装继续通过 `scripts/yarn-auth.cjs` 临时读取 GitHub CLI 凭据，避免 GitHub Packages 返回 401；不保存真实 Token。
- 验证命令：`yarn install`、`yarn build`、`yarn test`。
- 回滚方法：恢复上一版 package.json/yarn.lock 与依赖认证脚本。

## 2026-08-29：废弃 Skyline 独立域名并接入统一网关

- 影响机器：`chat-home-server`；服务端口仍为 `5040`。
- 关联版本：Skyline 本次完整 Git SHA 镜像；Gateway Nacos 路由 `/api/skyline/**`。
- 变更内容：删除版本化独立 Nginx 入口，部署时清理 `skyline.lisfes.com` 遗留配置；公开访问统一改为 Gateway `/api/skyline/**`。
- 机器侧操作：流水线删除共享 Nginx 中的 Skyline 专用配置并 reload，随后通过 Gateway 验证健康接口和首页。
- 验证命令：访问 `https://chat.lisfes.com/api/skyline/health/live`，预期返回 `{"status":"UP"}`；确认 Nginx 配置中不存在 `skyline.lisfes.com`。
- 回滚方法：恢复上一版 Skyline 镜像并从 Nacos 删除 `/api/skyline` 路由；如确需恢复旧域名，必须单独恢复 Nginx 配置和 DNS。

## 2026-08-29：部署前清理旧版 Nacos 覆盖项

- 变更内容：部署流水线自动从主机 `.env` 移除 `NACOS_REQUEST_TIMEOUT`、`NACOS_REGISTER_PORT`、`NACOS_REGISTER_IP`、`NACOS_REGISTER_REQUIRED`、`NACOS_GROUP` 和 `NACOS_CONFIG_GROUP`，统一使用共享包默认值。
- 修复原因：历史 `.env` 残留字段会覆盖新的端口和分组默认值，导致 Skyline 注册为旧端口 `4020` 而实际监听 `5040`。
- 影响范围：仅修改 Skyline 部署主机的启动覆盖项，不影响 Nacos 远端业务配置。

## 2026-08-29：部署时自动同步共享 Nginx 路由

- 影响范围：`chat-home-server` 的 Skyline 入口；不修改其他服务容器。
- 变更内容：部署步骤自动查找 `chat-web-nginx` 中包含 `skyline.lisfes.com` 的配置，将 Skyline upstream 更新为容器端口 `5040`；未找到既有配置时安装版本化入口文件，并在校验通过后 reload Nginx。
- 修复原因：Skyline 容器已迁移到 `5040`，旧 Nginx upstream 仍指向 `4020`，导致域名首页返回 `502`。
- 验证：部署后执行 Nginx 配置检查、容器 `/health/live`、域名 `/health/live` 及首页响应校验。
- 回滚：恢复上一版 Skyline 镜像，并将 Nginx Skyline upstream 改回对应端口后执行 `docker exec chat-web-nginx nginx -s reload`。

## 2026-08-29：放宽 Nginx reload 后域名校验时序

- 变更内容：域名健康检查和首页检查各自最多重试 10 次，覆盖 Nginx reload 后 Docker DNS/连接短暂切换窗口。
- 修复原因：容器和 Nginx 配置已正常，但 reload 后立即访问可能短暂返回 `502`，导致部署被误判失败。
- 验证：容器健康接口、域名 `/health/live` 和首页内容均在重试窗口内通过后才判定部署成功。

## 2026-08-29：统一 Nacos 启动参数转换

- 影响范围：本地开发和 `chat-home-server`；本次仅改造调用代码，不触发镜像构建或线上部署。
- 关联版本：等待 `@wlisfes/chat-web-base-schema` 发布包含 `forRootNacosRuntimeOptions` 的新版本。
- 变更内容：Skyline 直接调用 `NacosModule.forRoot(forRootNacosRuntimeOptions(process.env))`，移除逐字段环境变量映射。
- 机器侧操作：共享包发布并升级后再重建 Skyline；现有 Nacos 配置、端口和入口不变。
- 验证命令：共享包发布后执行 `yarn build && yarn test`，再按本服务健康检查验证。
- 回滚方法：恢复上一版共享包并还原旧的 `createNacosRuntimeOptions` 调用。

## 2026-08-29：统一 Skyline 监听端口为 5040

- 影响范围：本地开发和 `chat-home-server`；Company Runner 当前离线，本次不等待其部署结果。
- 关联版本：Skyline 本次 `developer` 配置提交；未合并 `main`，不触发镜像构建或线上部署。
- 变更内容：Skyline 容器、Nacos 注册、健康检查、Nginx upstream 和 `skyline.lisfes.com` 入口由 `4020` 统一为 `5040`；云端生产与 development Data ID 的 `server.port` 已同步为 `5040`。
- 机器侧操作：下次部署重新创建 Skyline 容器并加载新的共享入口配置；域名、Docker 网络和服务数据不变。
- 验证：检查容器内 `PORT=5040`、访问 `https://skyline.lisfes.com/health/live`，并确认 Nacos 注册实例端口为 `5040`。
- 回滚：恢复上一条健康 Skyline 完整 SHA，并将 Nacos、Nginx upstream 与健康检查端口恢复为旧值。

## 2026-08-29：统一环境示例并完善云端 Nacos 注释

- 影响范围：本地开发和 `chat-home-server`；Company Runner 当前离线，本次不等待其部署结果。
- 关联版本：Skyline 本次 `developer` 配置提交；未合并 `main`，不触发镜像构建或线上部署。
- 变更内容：`.env.example` 与其他微服务统一只描述 `NODE_ENV`、`PORT` 和 Nacos 参数；业务配置留在云端 Nacos，并为生产及 development Data ID 补充中文注释。
- 机器侧操作：无需修改端口、域名、Docker 网络或业务数据库；真实 Nacos 密钥继续只保存在部署主机 `.env`。
- 验证：检查两个 Skyline Nacos Data ID 的注释、执行 `yarn build`，并验证 `/health/live` 与服务注册。
- 回滚：恢复上一条健康 Skyline 完整 SHA；Nacos 配置和服务数据不回滚。

## 2026-08-29：Runner 标签统一为 chat-home-server

- 影响范围：仅 `chat-home-server`；原另一台部署机器已废弃并下线，不再恢复双机部署。
- 关联版本：Skyline 本次 `developer` 配置提交；未合并 `main`，不触发镜像构建或线上部署。
- 变更内容：现有单机部署的 Runner 选择标签由 `chat-server-home` 改为 `chat-home-server`，继续使用 `production-home` Environment、`skyline.lisfes.com` 和 `/opt/chat-web-skyline-service` 部署目录。
- 机器侧操作：Skyline 仓库在线 Runner 的自定义标签已由 `chat-server-home` 更新为 `chat-home-server`，systemd 服务保持运行；无需修改 `.env`、Nacos、端口、域名或 Docker 网络。
- 验证：校验 Actions YAML，确认现行配置不再引用 `chat-server-company`、`chat-server-home`、`production-company` 或部署矩阵。
- 回滚：若新标签无法调度，仅把当前单机任务和在线 Runner 的自定义标签临时改回 `chat-server-home`；不得恢复废弃机器的部署任务，服务数据不回滚。

## 2026-08-28：服务名改由环境变量提供

- 影响范围：本地开发和 Home；Company 单机例外和部署拓扑不变，本次只更新 `developer`。
- 关联版本：`@wlisfes/chat-web-base-schema@1.4.14`。
- 变更内容：`createNacosRuntimeOptions` 的 `serviceName` 改为读取 `NACOS_SERVICE_NAME`。
- 机器侧操作：在 `/opt/chat-web-skyline-service/.env` 中增加 `NACOS_SERVICE_NAME=chat-web-skyline-service` 后重新部署。
- 验证：执行项目完整校验，并确认 Nacos 中注册的服务名和 Data ID 正确。
- 回滚：恢复上一完整 Git SHA，并删除机器侧 `NACOS_SERVICE_NAME`。

## 2026-08-28：删除重复的 Nacos 端口入参

- 影响范围：Home；Company 单机例外和部署拓扑不变，本次只更新 `developer`。
- 关联版本：`@wlisfes/chat-web-base-schema@1.4.14`。
- 变更内容：删除 `createNacosRuntimeOptions` 的重复 `PORT` 入参，改由 `registerPort` 直接接收 `process.env.PORT`。
- 机器侧操作：无需新增环境变量，继续保留 `PORT`、`NACOS_SERVER` 和 `NACOS_NAMESPACE`。
- 验证：执行 `yarn format:check && yarn typecheck && yarn test --runInBand && yarn test:e2e --runInBand && yarn build`，并校验 Compose。
- 回滚：恢复上一条健康 Skyline 完整 SHA，并将共享包固定回 `1.4.13`。

## 2026-08-28：升级 Base Schema 并统一端口变量

- 影响范围：Home；Company 单机例外和部署拓扑不变，本次只更新 `developer`。
- 关联版本：`@wlisfes/chat-web-base-schema@1.4.13`，Data ID 仍为 `chat-web-skyline-service.yaml`。
- 变更内容：升级共享包，在 `NacosModule.forRoot()` 调用处显式映射 Nacos 环境；本地 `.env.example` 只保留 `NODE_ENV`、`PORT`、`NACOS_SERVER`、`NACOS_NAMESPACE` 四个字段，服务名继续由代码提供。
- 机器侧操作：Home 现有部署已使用 `PORT=4020`，无需新增变量；确认 `NACOS_SERVER`、`NACOS_NAMESPACE` 正确。
- 验证：执行 `yarn format:check && yarn typecheck && yarn test && yarn test:e2e && yarn build`，并校验 Compose；部署后检查 `/health/live` 和 Nacos 中的 `chat-web-skyline-service:4020` 实例。
- 回滚：恢复上一条健康 Skyline 完整 SHA，并将共享包固定回 `1.4.12`；Nacos 数据不回滚。

## 2026-08-27：补齐 Base Schema 对等依赖

- 影响范围：Home 镜像的依赖层；Company 单机例外、容器、域名、端口、Nacos Data ID 和部署拓扑不变，本次不发布。
- 关联版本：`@wlisfes/chat-web-base-schema@1.4.11`；依赖版本参考 `chat-web-account-service`。
- 变更内容：补齐 `@nestjs/swagger`、`@nestjs/typeorm`、`class-transformer`、`express`、`redis`、`typeorm`，继续使用 GitHub Packages `.npmrc`；Faker、MySQL 驱动和验证码等账号业务依赖不复制。
- 运行边界：TypeORM 与 Redis 只用于满足 Base Schema 对等依赖，当前 Skyline 不创建数据库或 Redis 连接。
- 机器侧操作：无；CI 继续使用 `NODE_AUTH_TOKEN`，Docker 继续通过 BuildKit `github_token` Secret 拉取私有包。
- 验证：冻结锁文件安装、全部对等依赖版本校验、Base Schema 全导出入口加载、格式检查、类型检查、Jest、E2E 和 Nest 构建。
- 回滚：回滚本提交；无数据库、Redis 或其他有状态数据变更。

## 2026-08-27：接入共享 Nacos 模块

- 影响范围：Home；Company 单机例外和现有部署拓扑不变，本次仅在 `developer` 开发。
- 关联版本：`@wlisfes/chat-web-base-schema@1.4.10`，Data ID `chat-web-skyline-service.yaml`。
- 变更内容：通过共享 `NacosModule.forRoot` 加载远端配置并注册 `chat-web-skyline-service`，不引入数据库、Redis 或业务模块。
- 机器侧操作：确认 `/opt/chat-web-skyline-service/.env` 包含 Home 的 `NACOS_SERVER` 和 `NACOS_NAMESPACE`。
- 验证：执行 `yarn format:check && yarn typecheck && yarn test && yarn test:e2e && yarn build`。
- 回滚：回滚本提交并删除机器 `.env` 中新增的 Nacos 连接项；Nacos Data ID 不回滚。

## 2026-08-27：还原为 NestJS 初始化空项目

- 影响范围：Home；保留现有容器、域名、Runner、Docker 网络与自动回滚，不执行线上部署。
- 工程重置：删除 Vue、SSR、Webpack、前端资源、模拟业务数据及其测试，恢复 NestJS 默认 `AppController`、`AppService`、`AppModule` 和启动入口。
- 依赖清理：删除 Nacos、`chat-web-base-schema`、Naive UI、Pinia、Vue 与旧 SSR 构建依赖；当前服务不连接任何下游。
- 部署适配：容器和流水线改为检查 `/health/live`，首页标志改为 `Hello World!`，删除 Nacos 配置引导和 favicon 验证。
- 机器侧操作：无；本次只在 `developer` 开发，不合并 `main`、不触发流水线。以后发布时，现有 `.env` 中多余的 Nacos 字段可保留但不会读取。
- 验证：执行格式检查、TypeScript 类型检查、Jest 单元/E2E 测试、Nest 构建及本地生产进程 HTTP 验证。
- 回滚：回滚到重置前的完整 SHA；本次无数据库、Redis 或其他有状态数据变更。

## 2026-08-26：新增 Skyline 站点图标

- 影响范围：Home；不修改 Company、Nacos、数据库、Redis 或共享 Nginx 配置。
- 变更内容：从 `nest-platform-manager` 复制 `favicon.ico`，在 SSR 文档头显式引用 `/favicon.ico`，并将 `public` 目录纳入生产镜像。
- 机器侧操作：无手工操作；`main` 流水线构建新镜像并更新 Home 容器。
- 验证：流水线请求 `https://skyline.lisfes.com/favicon.ico`；容器内校验 `/app/public/favicon.ico` 存在。
- 回滚：回滚到上一完整 SHA 镜像；本次无有状态数据变更。

## 2026-08-26：路径别名与生产运行时修复

- 影响范围：Home；不修改 Company、数据库、Redis、Nacos Data ID 或共享 Nginx 配置。
- 路径别名：统一 `@/*` 指向 `src/*`、`@web/*` 指向 `web/*`，并兼容 SSR 6 自动生成入口中固定的 Web 别名。
- 故障与回滚：首次部署的新镜像在生产依赖层启动时因顶层加载构建期 `webpack` 失败，流水线自动恢复上一健康镜像，线上服务未中断。
- 修复：Webpack 插件改为仅在构建钩子中延迟加载；使用生产依赖层验证容器健康、readiness 与 SSR 首页后重新发布。
- 回滚：回滚到上一完整 SHA 镜像；本次无有状态数据变更。

## 2026-08-26：清理重复配置并加强部署后 SSR 验证

- 影响范围：Home；不修改 Company、数据库、Redis、Nacos Data ID 或共享 Nginx 配置。
- 配置清理：删除被 Docker 部署提交错误恢复的 `src/config` 及孤立 Nacos 开关测试，Skyline 统一使用 `chat-web-base-schema` 的共享 `NacosModule`。
- 自动化：Home 部署后除 `/health/ready` 外，再访问 `https://skyline.lisfes.com/` 并校验 SSR 标志文本，避免只验证健康接口而遗漏首页渲染异常。
- 回滚：回滚到上一完整 SHA 镜像；本次无有状态数据变更。

## 2026-08-26：Home Docker 自动构建部署与独立域名

- 影响范围：Home；Company 当前离线，按用户明确批准的单机例外不创建 Company 部署任务。
- 关联版本：首次 Docker 自动部署提交；镜像由流水线使用合并后 `main` 的完整 `GITHUB_SHA` 标记。
- 容器与网络：新增 `chat-web-skyline-service`，容器端口 `4020`，不发布宿主机端口；Compose 项目 `chat-web-service`，接入外部 `chat-web-infrastructure`。
- 域名与 TLS：`https://skyline.lisfes.com` 由共享 `chat-web-nginx` 终止 TLS，并通过 Docker DNS 动态代理到 Skyline；继续使用 Home 已存在且包含该 SAN 的本地证书。
- 自动化：新增 main push / workflow dispatch 流水线，GitHub Hosted Runner 完整验证并只构建一次 SHA 镜像，`chat-server-home` 专用 Runner 部署；新容器失败时恢复旧镜像。
- Nacos：Data ID `chat-web-skyline-service.yaml` 净化为只含 `server.port: 4020`；删除旧配置误带的数据库节点，Skyline 仍不连接 MySQL 或 Redis。
- 日志：Compose 使用 `json-file`，单文件最大 `20m`、保留 `30` 个文件；Dozzle 从 Docker Socket 读取标准输出。
- 机器侧操作：创建 `/opt/chat-web-skyline-service/.env` 和专用 Runner；把版本化 `shared-ingress.conf` 同步到 Home Nginx 配置卷，`nginx -t` 通过后 reload。真实 Namespace、Token 和完整 `.env` 不写入仓库或日志。

### 验证

```bash
yarn test
docker inspect chat-web-skyline-service --format '{{.Config.Image}} {{.State.Health.Status}} {{.RestartCount}}'
docker exec chat-web-skyline-service node -e "require('http').get('http://127.0.0.1:4020/health/ready', response => process.exit(response.statusCode === 200 ? 0 : 1)).on('error', () => process.exit(1))"
curl -kfsS --resolve skyline.lisfes.com:443:127.0.0.1 https://skyline.lisfes.com/health/ready
docker logs --tail 100 chat-web-skyline-service
```

### 回滚

- 自动部署失败时由 `deploy.sh` 恢复上一完整 SHA 镜像。
- 手工回滚只对 `skyline-service` 执行 `docker compose up -d --no-deps`，不得使用 `--remove-orphans`。
- Nacos 和共享 Nginx 配置保持不变；本次没有数据库、Redis 或其他有状态数据需要回滚。

# 2026-09-06：补齐网关身份上下文运行配置

- 变更内容：保留既有 Skyline Nacos 配置，仅追加缺失的 `gateway.principal` 节点，使最新共享鉴权链路可以启动。
- 影响机器：`chat-home-server`；不修改既有数据库、Redis、服务凭据及注释。

### 本机部署网络边界

- GitHub 托管任务负责源码检出、验证、镜像构建和部署文件编码，构建状态保留在 GitHub Actions。
- `chat-home-server` 自托管部署任务禁止使用 `actions/checkout`，也不得从 `codeload.github.com` 下载源码或 Action。
- 本机部署任务只接收 GitHub 构建任务输出的镜像引用和部署文件内容，然后从 GHCR 拉取镜像并执行本机 Docker 部署。
- 本机任务权限固定为 `contents: none`、`packages: read`，避免 Actions 为读取仓库隐式准备源码。
