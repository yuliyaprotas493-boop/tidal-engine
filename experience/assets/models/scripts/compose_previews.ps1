Add-Type -AssemblyName System.Drawing

$root = Split-Path $PSScriptRoot -Parent
$manifestPath = Join-Path $root 'manifest_M01-M10.json'
$previewDir = Join-Path $root 'previews'
$manifest = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json

$titles = @{
  'M01' = @('M01 白颊黑雁  Barnacle Goose', '3 姿态：站立 / 觅食 / 警戒  ·  灰背白腹 黑颈白颊  ·  预算 ≤ 3,000 tris / 姿态')
  'M02' = @('M02 白额雁  White-fronted Goose', '骨骼 6 骨 + 3 段 Action 动画：Flap 扇翅 / Glide 滑翔 / Turn 转弯  ·  预算 ≤ 4,000 tris')
  'M03' = @('M03 雁群 40 只  Goose Flock', '40 个实例节点共享 3 套扇翅相位网格  ·  V 形编队  ·  群宽 ~59 m  ·  实例化')
  'M04' = @('M04 红谷仓  Red Barn', '3 种破损度：完好 Intact / 风化 Weathered / 破败 Dilapidated  ·  红竖板 灰瓦楞顶 白门窗  ·  预算 ≤ 5,000 tris')
  'M05' = @('M05 观测棚 + 望远镜  Observation Shed & Scope', '4×3×2.6 m 暗木棚框 观察窗 搁板  ·  三脚架单筒望远镜  ·  预算 ≤ 4,000 tris')
  'M06' = @('M06 观鸟塔  Birdwatching Tower', '四柱 交叉撑 斜梯 平台 栏杆 尖顶  ·  高 9.2 m  ·  预算 ≤ 6,000 tris')
  'M07' = @('M07 白桦  Birch', '5 变体  ·  白干黑环纹 稀疏黄绿叶团  ·  高 12.4–17.9 m  ·  预算 ≤ 2,000 tris / 棵')
  'M08' = @('M08 欧洲赤松  Scots Pine', '5 变体  ·  橙红上干 伞状针叶团  ·  高 15.0–22.0 m  ·  预算 ≤ 2,000 tris / 棵')
  'M09' = @('M09 挪威云杉  Norway Spruce', '5 变体  ·  锥形深绿 层叠垂枝  ·  高 18.0–25.0 m  ·  预算 ≤ 2,500 tris / 棵')
  'M10' = @('M10 灰桤木 / 柳灌丛  Alder & Willow Shrub', '3 变体  ·  多干灌丛 灰绿叶  ·  高 3.5–5.7 m  ·  预算 ≤ 1,500 tris')
}

$rowNames = @{
  'M01' = @{ 'v1' = @('站立  Standing', '灰背偏中 · 抬头直立'); 'v2' = @('觅食  Foraging', '灰背偏深 · 低头啄食'); 'v3' = @('警戒  Alert', '灰背偏浅 · 伸颈警戒') }
  'M02' = @{ 'all' = @('白额雁  White-fronted Goose', '灰褐体 · 白额 · 橙嘴橙腿 · 腹黑斑 · 翼尖深色') }
  'M03' = @{ 'all' = @('40 只 V 形编队  Flock40', '位置/朝向/缩放/翼相错开'); 'phase0' = @('扇翅相 1  翼上扬 Up', '共享网格 WingPhase_Up'); 'phase1' = @('扇翅相 2  翼下压 Down', '共享网格 WingPhase_Down'); 'phase2' = @('扇翅相 3  翼平展 Level', '共享网格 WingPhase_Level') }
  'M04' = @{ 'v1' = @('完好  V1_Intact', '红竖板完整 · 灰顶 · 白框门窗'); 'v2' = @('风化  V2_Weathered', '掉漆/褪色木板 · 局部缺板'); 'v3' = @('破败  V3_Dilapidated', '缺板露暗内衬 · 缺屋面露椽 · 斜挂门板') }
  'M05' = @{ 'all' = @('观测棚 + 望远镜', '棚 4×3×2.6 m · 观察窗 · 橄榄绿单筒 + 三脚架') }
  'M06' = @{ 'all' = @('观鸟塔', '四柱外张 · X 交叉撑 · 平台栏杆 · 单跑斜梯 · 四坡尖顶') }
  'M07' = @{ 'v1' = @('高瘦  V1_TallSlim', '单白干 · 紧凑冠'); 'v2' = @('双干  V2_TwinStem', '双白干 · 宽叶团'); 'v3' = @('倾斜  V3_Leaning', '弯曲斜干 · 偏侧冠'); 'v4' = @('宽冠  V4_BroadCrown', '粗壮主干 · 金黄秋叶'); 'v5' = @('曲干疏冠  V5_CurvedSparse', 'S 弯干 · 疏朗浅绿叶') }
  'M08' = @{ 'v1' = @('幼直  V1_YoungStraight', '直干 · 紧凑伞冠'); 'v2' = @('风斜  V2_LeaningWindswept', '斜干 · 偏冠'); 'v3' = @('分叉冠  V3_ForkedCrown', '多主枝 · 双层伞冠'); 'v4' = @('老宽  V4_OldBroad', '粗干 · 大冠幅'); 'v5' = @('高平顶  V5_TallFlatTop', '最高 · 宽平顶冠') }
  'M09' = @{ 'v1' = @('经典锥形  V1_ClassicCone', '9 层裙枝 · 标准锥'); 'v2' = @('高密  V2_TallDense', '10 层 · 深绿浓密'); 'v3' = @('窄疏  V3_NarrowSparse', '10 层 · 窄冠偏浅'); 'v4' = @('老宽  V4_OldWide', '11 层 · 宽大垂枝'); 'v5' = @('巨型尖塔  V5_GiantSpire', '12 层 · 25 m 尖塔') }
  'M10' = @{ 'v1' = @('灰桤木丛  V1_GreyAlderClump', '5 干 · 灰绿叶'); 'v2' = @('直立柳  V2_UprightWillow', '4 干 · 直立浅灰绿'); 'v3' = @('低密灌丛  V3_LowDenseShrub', '6 干 · 低矮深绿') }
}

$bg = [System.Drawing.ColorTranslator]::FromHtml('#1b2226')
$headerBg = [System.Drawing.ColorTranslator]::FromHtml('#263136')
$labelBg = [System.Drawing.ColorTranslator]::FromHtml('#212b2f')
$cellBg = [System.Drawing.ColorTranslator]::FromHtml('#2a3539')
$text = [System.Drawing.ColorTranslator]::FromHtml('#eef1ee')
$accent = [System.Drawing.ColorTranslator]::FromHtml('#e2b25c')
$muted = [System.Drawing.ColorTranslator]::FromHtml('#aab5b2')
$border = [System.Drawing.ColorTranslator]::FromHtml('#3c494d')

$fontTitle = [System.Drawing.Font]::new('Microsoft YaHei', 22, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
$fontSub = [System.Drawing.Font]::new('Microsoft YaHei', 13, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
$fontCol = [System.Drawing.Font]::new('Microsoft YaHei', 14, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
$fontRowTitle = [System.Drawing.Font]::new('Microsoft YaHei', 15, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
$fontRowSub = [System.Drawing.Font]::new('Microsoft YaHei', 12, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
$fontRowStat = [System.Drawing.Font]::new('Microsoft YaHei', 12, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
$fontFooter = [System.Drawing.Font]::new('Microsoft YaHei', 12, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
$fontHeaderSmall = [System.Drawing.Font]::new('Microsoft YaHei', 11, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)

function Get-StatText($item, $rowKey, $rowLabel, $entry) {
  $l0 = $entry.variants.LOD0
  if ($item -eq 'M03') {
    if ($rowKey -eq 'all') {
      $s = $l0.Flock40
      return @("总实例面数 $($s.instanced_total_tris) tris  (单鸟 $($s.tris_per_bird) × 40)", "文件内共享网格 $($s.unique_mesh_count) 套 / $($s.unique_tris) tris", "编队包围盒 $($s.span_m[0]) × $($s.span_m[1]) × $($s.span_m[2]) m")
    } else {
      return @("共享鸟网格 $($l0.Flock40.tris_per_bird) tris / 只", "40 实例中 3 套网格之一", "LOD1 单鸟 $($entry.variants.LOD1.Flock40.tris_per_bird) tris")
    }
  }
  if ($rowLabel -match '_(.+)$' -and $item -in @('M01','M04','M07','M08','M09','M10')) {
    $vk = $rowLabel.Substring($rowLabel.IndexOf('_') + 1)
    $s = $l0.$vk
    $l1 = $entry.variants.LOD1.$vk
  } else {
    $vk = $entry.english
    $s = $l0.$vk
    $l1 = $entry.variants.LOD1.$vk
  }
  if ($null -eq $s) {
    $p = $l0.PSObject.Properties | Select-Object -First 1
    $s = $p.Value
    $l1 = ($entry.variants.LOD1.PSObject.Properties | Select-Object -First 1).Value
  }
  $tris = [int]$s.tris
  $size = "$($s.size_m[0]) × $($s.size_m[1]) × $($s.size_m[2]) m"
  $lines = @("LOD0  $tris tris   ·   LOD1  $([int]$l1.tris) tris", "尺寸 X×Y×Z  $size")
  if ($item -eq 'M02') {
    $lines += "动画  Flap / Glide / Turn  (1.04 s loop)"
  }
  if ($item -eq 'M01') {
    $lines += "预算 ≤ 3,000 tris / 姿态"
  }
  return $lines
}

foreach ($item in @('M01','M02','M03','M04','M05','M06','M07','M08','M09','M10')) {
  $entry = $manifest.$item
  $rows = @($entry.preview_rows)
  $panelMaxW = 336
  $panelMaxH = if ($item -eq 'M06') { 380 } else { 294 }
  $labelW = 300; $cellW = 356; $padX = 22; $headerH = 82; $colH = 30; $footerH = 56
  $width = $padX * 2 + $labelW + 3 * $cellW
  # compute scaled panel heights
  $rowHeights = @()
  foreach ($row in $rows) {
    $img = [System.Drawing.Image]::FromFile($row.panels[0])
    $sc = [Math]::Min($panelMaxW / $img.Width, $panelMaxH / $img.Height)
    $rowHeights += [int][Math]::Ceiling($img.Height * $sc) + 16
    $img.Dispose()
  }
  $rowsTotal = ($rowHeights | Measure-Object -Sum).Sum
  $height = $headerH + $colH + $rowsTotal + $footerH + 12
  $bmp = [System.Drawing.Bitmap]::new($width, $height)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
  $g.Clear($bg)
  # header
  $g.FillRectangle([System.Drawing.SolidBrush]::new($headerBg), 0, 0, $width, $headerH)
  $g.DrawString($titles[$item][0], $fontTitle, [System.Drawing.SolidBrush]::new($text), $padX, 14)
  $g.DrawString($titles[$item][1], $fontSub, [System.Drawing.SolidBrush]::new($muted), $padX + 2, 50)
  $tag = "LOD0 三视图  ·  ORTHO FRONT / SIDE / TOP"
  $g.DrawString($tag, $fontHeaderSmall, [System.Drawing.SolidBrush]::new($accent), $width - 330, 24)
  # column header
  $colY = $headerH
  $g.DrawString("变体 / VARIANT", $fontCol, [System.Drawing.SolidBrush]::new($muted), $padX + 6, $colY + 5)
  $colNames = @('正视图  FRONT  (from -Y)', '侧视图  SIDE  (from +X)', '俯视图  TOP  (from +Z)')
  for ($c = 0; $c -lt 3; $c++) {
    $g.DrawString($colNames[$c], $fontCol, [System.Drawing.SolidBrush]::new($muted), $padX + $labelW + $c * $cellW + 10, $colY + 5)
  }
  $y = $headerH + $colH
  for ($ri = 0; $ri -lt $rows.Count; $ri++) {
    $row = $rows[$ri]
    $rh = $rowHeights[$ri]
    # label cell
    $g.FillRectangle([System.Drawing.SolidBrush]::new($labelBg), $padX, $y + 2, $labelW - 8, $rh - 4)
    $g.DrawRectangle([System.Drawing.Pen]::new($border, 1), $padX, $y + 2, $labelW - 8, $rh - 4)
    $rn = $rowNames[$item][$row.key]
    if ($null -eq $rn) { $rn = @($row.label, '') }
    $g.DrawString($rn[0], $fontRowTitle, [System.Drawing.SolidBrush]::new($text), $padX + 12, $y + 12)
    $g.DrawString($rn[1], $fontRowSub, [System.Drawing.SolidBrush]::new($muted), $padX + 12, $y + 35)
    $stats = Get-StatText $item $row.key $row.label $entry
    $sy = $y + 57
    foreach ($line in $stats) {
      $brush = if ($line -match '^LOD0') { $accent } else { $text }
      $font = if ($line -match '^LOD0') { $fontRowStat } else { $fontRowSub }
      $g.DrawString($line, $font, [System.Drawing.SolidBrush]::new($brush), $padX + 12, $sy)
      $sy += 19
    }
    # panels
    for ($c = 0; $c -lt 3; $c++) {
      $cx = $padX + $labelW + $c * $cellW
      $g.FillRectangle([System.Drawing.SolidBrush]::new($cellBg), $cx + 4, $y + 2, $cellW - 8, $rh - 4)
      $img = [System.Drawing.Image]::FromFile($row.panels[$c])
      $sc = [Math]::Min(($cellW - 16) / $img.Width, ($rh - 16) / $img.Height)
      $dw = [int]($img.Width * $sc); $dh = [int]($img.Height * $sc)
      $dx = [int]($cx + ($cellW - $dw) / 2)
      $dy = [int]($y + ($rh - $dh) / 2)
      $g.DrawImage($img, $dx, $dy, $dw, $dh)
      $g.DrawRectangle([System.Drawing.Pen]::new($border, 1), $cx + 4, $y + 2, $cellW - 8, $rh - 4)
      $img.Dispose()
    }
    $y += $rh
  }
  # footer
  $fy = $height - $footerH + 4
  $g.DrawLine([System.Drawing.Pen]::new($border, 1), $padX, $fy - 4, $width - $padX, $fy - 4)
  $f0 = $entry.files.LOD0; $f1 = $entry.files.LOD1
  $line1 = "交付 GLB:  $($f0.file)  ($([Math]::Round($f0.bytes/1KB,1)) KB)   +   $($f1.file)  ($([Math]::Round($f1.bytes/1KB,1)) KB)"
  $line2 = "单位: 米 (metric, scale 1.0)  ·  glTF 2.0 +Y up  ·  原点: 鸟=身体中心，其余=地面中心  ·  纯分色材质无外部贴图  ·  Blender 5.3.1 EEVEE  ·  变体只读分色/体量/构图，不重复"
  $g.DrawString($line1, $fontRowStat, [System.Drawing.SolidBrush]::new($text), $padX, $fy + 4)
  $g.DrawString($line2, $fontFooter, [System.Drawing.SolidBrush]::new($muted), $padX, $fy + 24)
  $g.Dispose()
  $out = Join-Path $previewDir ("三视图_{0}_{1}.jpg" -f $item, $entry.english)
  $bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Jpeg)
  $bmp.Dispose()
  Write-Output "$out  ($width x $height)"
}