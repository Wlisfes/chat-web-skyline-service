const test = require('node:test')
const assert = require('node:assert/strict')
require('reflect-metadata')

const { HealthService } = require('../dist/health/health.service')
const { AppService } = require('../dist/app.service')
const { AppController } = require('../dist/app.controller')

function createHealthService(entityMetadatas = [], rows = []) {
    return new HealthService({
        isInitialized: true,
        entityMetadatas,
        async query() {
            return rows
        }
    })
}

test('尚未注册业务表时只检查数据库连接', async () => {
    const result = await createHealthService().getReadiness()
    assert.equal(result.status, 'UP')
    assert.equal(result.database.requiredTableCount, 0)
    assert.deepEqual(result.database.missingTables, [])
    assert.equal(result.auth.mode, 'gateway-principal')
})

test('缺失业务表时就绪检查返回 DOWN', async () => {
    const result = await createHealthService([{ tableName: 'tb_skyline_user' }], []).getReadiness()
    assert.equal(result.status, 'DOWN')
    assert.deepEqual(result.database.missingTables, ['tb_skyline_user'])
})

test('就绪检查路由同时注册 /health 与 /health/ready', () => {
    const path = Reflect.getMetadata('path', AppController.prototype.httpBaseSkylineReadyHealth)
    assert.deepEqual(path, ['health', 'health/ready'])
})

test('就绪时返回明细，未就绪时抛出 503', async () => {
    const logger = { log() {} }
    const ready = { status: 'UP', database: {}, auth: {}, timestamp: '2026-12-20T00:00:00.000Z' }
    const appService = new AppService(logger, { getReadiness: async () => ready })
    assert.deepEqual(await appService.httpBaseSkylineReadyHealth(), ready)

    const down = new AppService(logger, { getReadiness: async () => ({ ...ready, status: 'DOWN' }) })
    await assert.rejects(
        () => down.httpBaseSkylineReadyHealth(),
        error => error.getStatus() === 503 && error.getResponse().message === 'Skyline 服务尚未就绪'
    )
})
