import fs from 'node:fs'
import path from 'node:path'

// 仅在测试副本中模拟 1.1.1 的安装结果，保留原始快照链中的旧清单路径。
export function previousLayout(root){
  const dir=path.join(root,'.devbotflow')
  const lock='.devbotflow/devbotflow.lock.json'
  const previous='.agents/devbotflow.lock.json'
  fs.renameSync(path.join(root,lock),path.join(root,previous))
  for(const name of fs.readdirSync(dir).filter(s=>s.endsWith('.json'))){
    const file=path.join(dir,name)
    const record=JSON.parse(fs.readFileSync(file))
    for(const row of record.rows)if(row.key===lock)row.key=previous
    fs.writeFileSync(file,JSON.stringify(record,null,2)+'\n')
  }
  fs.writeFileSync(path.join(dir,'.gitignore'),'*\n')
  fs.renameSync(dir,path.join(root,'.agents/.devbotflow'))
}
