import {execFileSync} from 'node:child_process';
import {win32} from 'node:path';

const promptScript=String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$form = [System.Windows.Forms.Form]::new()
$form.Text = 'Jacare Central - Vincular Tecno'
$form.ClientSize = [System.Drawing.Size]::new(470, 150)
$form.StartPosition = 'CenterScreen'
$form.FormBorderStyle = 'FixedDialog'
$form.MaximizeBox = $false
$form.MinimizeBox = $false
$form.TopMost = $true

$label = [System.Windows.Forms.Label]::new()
$label.Text = 'Pega el codigo nuevo de Central. No uses tu clave de Google.'
$label.SetBounds(15, 16, 440, 23)
$inputBox = [System.Windows.Forms.TextBox]::new()
$inputBox.UseSystemPasswordChar = $true
$inputBox.ShortcutsEnabled = $true
$inputBox.SetBounds(15, 50, 440, 26)
$paste = [System.Windows.Forms.Button]::new()
$paste.Text = 'Pegar'
$paste.SetBounds(15, 100, 95, 29)
$paste.Add_Click({
  try {
    if ([System.Windows.Forms.Clipboard]::ContainsText()) {
      $inputBox.Text = [System.Windows.Forms.Clipboard]::GetText().Trim()
    }
  } catch {}
  [void]$inputBox.Focus()
})
$continue = [System.Windows.Forms.Button]::new()
$continue.Text = 'Continuar'
$continue.SetBounds(250, 100, 97, 29)
$continue.Add_Click({
  if ($inputBox.Text.Trim() -cmatch '^jct_[a-zA-Z0-9_-]{43}$') {
    $form.DialogResult = [System.Windows.Forms.DialogResult]::OK
    $form.Close()
  } else {
    [void][System.Windows.Forms.MessageBox]::Show($form, 'Pega solo el codigo completo de Central, no la contrasena.', 'Codigo invalido')
    [void]$inputBox.Focus()
  }
})
$cancel = [System.Windows.Forms.Button]::new()
$cancel.Text = 'Cancelar'
$cancel.SetBounds(356, 100, 99, 29)
$cancel.DialogResult = [System.Windows.Forms.DialogResult]::Cancel
$form.Controls.AddRange(@($label,$inputBox,$paste,$continue,$cancel))
$form.AcceptButton = $continue
$form.CancelButton = $cancel
$form.Add_Shown({[void]$inputBox.Focus()})
try {
  if ($form.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
    [Console]::Out.Write($inputBox.Text.Trim())
  }
} finally {
  $inputBox.Clear()
  $form.Dispose()
}
`;

export function askWindowsLinkCode({run=execFileSync,root=process.env.SystemRoot||'C:\\Windows'}={}){
  const binary=win32.join(root,'System32','WindowsPowerShell','v1.0','powershell.exe');
  const script=Buffer.from(promptScript,'utf16le').toString('base64');
  try{
    const value=run(binary,['-NoProfile','-NonInteractive','-STA','-EncodedCommand',script],
      {encoding:'utf8',stdio:['ignore','pipe','ignore'],windowsHide:true,timeout:300000,maxBuffer:4096}).trim();
    return /^jct_[a-zA-Z0-9_-]{43}$/.test(value)?value:null;
  }catch{throw Error('No se pudo abrir la ventana de vinculacion de Windows.');}
}

// Opt-in and single-purpose: ignore all clipboard contents except a Central pairing code.
const clipboardScript=String.raw`
$ErrorActionPreference = 'Stop'
$copied = [string](Microsoft.PowerShell.Management\Get-Clipboard -Raw)
$copied = $copied.Trim()
if ($copied -cmatch '^jct_[a-zA-Z0-9_-]{43}$') { [Console]::Out.Write($copied) }
`;

export function readWindowsPairingClipboard({run=execFileSync,root=process.env.SystemRoot||'C:\\Windows'}={}){
  const binary=win32.join(root,'System32','WindowsPowerShell','v1.0','powershell.exe');
  const script=Buffer.from(clipboardScript,'utf16le').toString('base64');
  try{
    const value=run(binary,['-NoProfile','-NonInteractive','-STA','-EncodedCommand',script],
      {encoding:'utf8',stdio:['ignore','pipe','ignore'],windowsHide:true,timeout:10000,maxBuffer:4096}).trim();
    return /^jct_[a-zA-Z0-9_-]{43}$/.test(value)?value:null;
  }catch{throw Error('No se pudo leer el código del portapapeles de Windows.');}
}
