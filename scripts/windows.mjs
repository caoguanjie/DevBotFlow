import fs from 'node:fs'
import path from 'node:path'
import {spawnSync} from 'node:child_process'

// Resolve tools before switching to a candidate repository. Avoid current-directory lookup.
export function findTool(name, allowCmd=false) {
  if (process.platform !== 'win32') return name
  const dirs = (process.env.PATH ?? '').split(';').map(dir=>dir.replace(/^"|"$/g,'')).filter(path.isAbsolute)
  for (const dir of dirs) {
    for (const ext of allowCmd ? ['.exe','.cmd'] : ['.exe']) {
      const file = path.join(dir,name+ext)
      if (fs.statSync(file,{throwIfNoEntry:false})?.isFile()) return file
    }
  }
  throw Error('在 PATH 的绝对目录中找不到 '+name)
}

export function systemTool(file) {
  const dir = process.env.SystemRoot
  if (!dir || !path.isAbsolute(dir)) throw Error('无法确定 Windows 系统目录')
  return path.join(dir,'System32',file)
}

// POSIX mode bits cannot protect a private ZIP on Windows. Create it with an
// explicit access list. Existing files pass their own access rules to the new file.
export function writeWindowsFile(file,data,original='') {
  const shell = systemTool('WindowsPowerShell/v1.0/powershell.exe')
  const script = `
    $ErrorActionPreference = 'Stop'
    $access = [System.Security.AccessControl.AccessControlSections]::Access
    $security = [System.Security.AccessControl.FileSecurity]::new()
    if ($env:DEVBOTFLOW_SOURCE_FILE) {
      $old = [System.IO.File]::GetAccessControl($env:DEVBOTFLOW_SOURCE_FILE, $access)
      $security.SetSecurityDescriptorSddlForm($old.GetSecurityDescriptorSddlForm($access), $access)
    } else {
      $sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
      $security.SetAccessRuleProtection($true, $false)
      $security.AddAccessRule([System.Security.AccessControl.FileSystemAccessRule]::new($sid,'FullControl','Allow'))
    }
    $out = [System.IO.FileStream]::new($env:DEVBOTFLOW_NEW_FILE, [System.IO.FileMode]::CreateNew,
      [System.Security.AccessControl.FileSystemRights]::Write, [System.IO.FileShare]::None,
      4096, [System.IO.FileOptions]::None, $security)
    try { [Console]::OpenStandardInput().CopyTo($out) } finally { $out.Dispose() }
  `
  const result = spawnSync(shell,['-NoLogo','-NonInteractive','-NoProfile','-Command',script],{
    cwd:path.dirname(shell),env:{...process.env,DEVBOTFLOW_SOURCE_FILE:original,DEVBOTFLOW_NEW_FILE:file},
    windowsHide:true,input:data,timeout:30000
  })
  if (result.error) throw result.error
  if (result.status !== 0 || !fs.lstatSync(file,{throwIfNoEntry:false})?.isFile() || !fs.readFileSync(file).equals(data)) {
    throw Error('Windows 文件权限或内容校验失败，请检查 Windows PowerShell 与目标目录权限 '+file)
  }
}
