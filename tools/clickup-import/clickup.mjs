// A READ-ONLY ClickUp client. There is deliberately no way to send anything but a GET from here.
// It paces itself well under ClickUp's per-key limit, because the live site may use the same key.

const BASE = 'https://api.clickup.com/api/v2'
const PER_MINUTE = 40

export function createReader(token, { fetchImpl = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now } = {}) {
  const sent = []
  let requests = 0

  async function get(path, attempt = 0) {
    while (sent.length >= PER_MINUTE) {
      const wait = sent[0] + 60_000 - now()
      if (wait > 0) await sleep(wait)
      sent.shift()
    }
    sent.push(now())
    requests++
    const res = await fetchImpl(BASE + path, { method: 'GET', headers: { Authorization: token } })
    // Someone else (the live site) is using the key too: back off and leave it room.
    if ((res.status === 429 || res.status >= 500) && attempt < 5) {
      await sleep(res.status === 429 ? 65_000 : 5_000)
      return get(path, attempt + 1)
    }
    if (!res.ok) throw new Error(`ClickUp said ${res.status} for ${path.split('?')[0]}`)
    const remaining = Number(res.headers?.get?.('x-ratelimit-remaining') ?? NaN)
    if (remaining < 30) await sleep(20_000)
    return res.json()
  }

  async function listTasks(listId) {
    const tasks = []
    for (let page = 0; page < 50; page++) {
      const data = await get(`/list/${listId}/task?include_closed=true&subtasks=true&page=${page}`)
      tasks.push(...(data.tasks ?? []))
      if (data.last_page || !data.tasks?.length) break
    }
    return tasks
  }

  async function comments(taskId) {
    const all = []
    let query = ''
    for (let i = 0; i < 40; i++) {
      const page = (await get(`/task/${taskId}/comment${query}`)).comments ?? []
      all.push(...page)
      if (page.length < 25) break
      const oldest = page[page.length - 1]
      query = `?start=${oldest.date}&start_id=${oldest.id}`
    }
    for (const c of [...all]) {
      if (Number(c.reply_count) > 0) all.push(...((await get(`/comment/${c.id}/reply`)).comments ?? []))
    }
    return all
  }

  return {
    get,
    requestCount: () => requests,
    folders: async (spaceId) => (await get(`/space/${spaceId}/folder`)).folders ?? [],
    looseLists: async (spaceId) => (await get(`/space/${spaceId}/list`)).lists ?? [],
    listTasks,
    task: (taskId) => get(`/task/${taskId}?include_subtasks=true&include_markdown_description=true`),
    comments,
  }
}
