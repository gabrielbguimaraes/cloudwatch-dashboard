package com.cloudwatchdashboard

import android.content.Intent
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.pdf.PdfDocument
import android.net.Uri
import androidx.core.content.FileProvider
import com.facebook.react.bridge.*
import java.io.File
import java.io.FileOutputStream
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class PdfPrintModule(private val reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "PdfPrintModule"

    private fun resolveStatusColor(status: String): Int = when (status.uppercase(Locale.ROOT)) {
        "CRITICAL", "FAILED" -> Color.parseColor("#DC2626")
        "WARNING", "DEGRADED" -> Color.parseColor("#D97706")
        "OFFLINE", "STOPPED" -> Color.parseColor("#64748B")
        else -> Color.parseColor("#16A34A")
    }

    private fun resolveStatusLabel(status: String): String = when (status.uppercase(Locale.ROOT)) {
        "CRITICAL" -> "CRITICO"
        "WARNING" -> "ATENCAO"
        "OFFLINE", "STOPPED" -> "PARADO"
        else -> "OPERACIONAL"
    }

    @ReactMethod
    fun printToFileAsync(options: ReadableMap, promise: Promise) {
        try {
            val serverName = if (options.hasKey("serverName")) options.getString("serverName") ?: "Servidor" else "Servidor"
            val provider = if (options.hasKey("provider")) options.getString("provider") ?: "OCI" else "OCI"
            val region = if (options.hasKey("region")) options.getString("region") ?: "sa-saopaulo-1" else "sa-saopaulo-1"
            val status = if (options.hasKey("status")) options.getString("status") ?: "HEALTHY" else "HEALTHY"
            val cpu = if (options.hasKey("cpu")) options.getString("cpu") ?: "0%" else "0%"
            val memory = if (options.hasKey("memory")) options.getString("memory") ?: "0%" else "0%"
            val auditor = if (options.hasKey("auditor")) options.getString("auditor") ?: "Joao Gabriel Barros Guimaraes - FATEC 4DSM" else "Joao Gabriel Barros Guimaraes - FATEC 4DSM"
            val ocid = if (options.hasKey("ocid")) options.getString("ocid") ?: "" else ""
            val sla = if (options.hasKey("sla")) options.getString("sla") ?: "99.95%" else "99.95%"

            val document = PdfDocument()
            val pageInfo = PdfDocument.PageInfo.Builder(595, 842, 1).create()
            val page = document.startPage(pageInfo)
            val canvas = page.canvas

            val bgPaint = Paint().apply { color = Color.parseColor("#091122") }
            canvas.drawRect(0f, 0f, 595f, 95f, bgPaint)

            val titlePaint = Paint().apply {
                color = Color.WHITE
                textSize = 14.5f
                isFakeBoldText = true
                isAntiAlias = true
            }
            canvas.drawText("CloudWatch Dashboard - Relatorio de Telemetria e SLA", 28f, 44f, titlePaint)

            val subTitlePaint = Paint().apply {
                color = Color.parseColor("#38BDF8")
                textSize = 9.5f
                isAntiAlias = true
            }
            canvas.drawText("Auditoria Tecnica e Monitoramento Multi-Cloud (OCI / AWS / GCP)", 28f, 66f, subTitlePaint)

            val bodyBg = Paint().apply { color = Color.parseColor("#F8FAFC") }
            canvas.drawRect(0f, 95f, 595f, 842f, bodyBg)

            val nowStr = SimpleDateFormat("dd/MM/yyyy 'as' HH:mm:ss", Locale.getDefault()).format(Date())
            val metaPaint = Paint().apply {
                color = Color.parseColor("#475569")
                textSize = 9f
                isAntiAlias = true
            }
            val metaBold = Paint().apply {
                color = Color.parseColor("#0F172A")
                textSize = 9f
                isFakeBoldText = true
                isAntiAlias = true
            }

            canvas.drawText("Data de Emissao:", 28f, 125f, metaBold)
            canvas.drawText(nowStr, 120f, 125f, metaPaint)

            canvas.drawText("Auditor Tecnico:", 28f, 143f, metaBold)
            canvas.drawText(auditor, 120f, 143f, metaPaint)

            canvas.drawText("Disponibilidade SLA:", 340f, 125f, metaBold)
            canvas.drawText(sla, 455f, 125f, metaPaint)

            canvas.drawText("Identificador:", 340f, 143f, metaBold)
            val ocidShort = if (ocid.length > 24) ocid.substring(0, 24) + "..." else ocid
            canvas.drawText(ocidShort, 415f, 143f, metaPaint)

            val thBg = Paint().apply { color = Color.parseColor("#1E293B") }
            canvas.drawRoundRect(RectF(28f, 170f, 567f, 198f), 6f, 6f, thBg)

            val thText = Paint().apply {
                color = Color.WHITE
                textSize = 8.5f
                isFakeBoldText = true
                isAntiAlias = true
            }
            canvas.drawText("NOME DO SERVIDOR", 38f, 188f, thText)
            canvas.drawText("PROVEDOR", 200f, 188f, thText)
            canvas.drawText("REGIAO", 280f, 188f, thText)
            canvas.drawText("SEMAFORO", 370f, 188f, thText)
            canvas.drawText("CPU", 475f, 188f, thText)
            canvas.drawText("MEMORIA", 520f, 188f, thText)

            val trBg = Paint().apply { color = Color.WHITE }
            canvas.drawRoundRect(RectF(28f, 204f, 567f, 242f), 6f, 6f, trBg)

            val borderPaint = Paint().apply {
                color = Color.parseColor("#E2E8F0")
                style = Paint.Style.STROKE
                strokeWidth = 1f
            }
            canvas.drawRoundRect(RectF(28f, 204f, 567f, 242f), 6f, 6f, borderPaint)

            val trText = Paint().apply {
                color = Color.parseColor("#0F172A")
                textSize = 8.5f
                isAntiAlias = true
            }
            val trTextBold = Paint().apply {
                color = Color.parseColor("#0F172A")
                textSize = 8.5f
                isFakeBoldText = true
                isAntiAlias = true
            }

            val displayName = if (serverName.length > 24) serverName.substring(0, 24) + ".." else serverName
            canvas.drawText(displayName, 38f, 226f, trTextBold)
            canvas.drawText(provider, 200f, 226f, trText)
            canvas.drawText(region, 280f, 226f, trText)

            val statusColor = resolveStatusColor(status)
            val statusPaint = Paint().apply {
                color = statusColor
                textSize = 8.5f
                isFakeBoldText = true
                isAntiAlias = true
            }
            val dotPaint = Paint().apply {
                color = statusColor
                isAntiAlias = true
            }
            val statusText = resolveStatusLabel(status)
            canvas.drawCircle(374f, 223f, 3.5f, dotPaint)
            canvas.drawText(statusText, 382f, 226f, statusPaint)
            canvas.drawText(cpu, 475f, 226f, trTextBold)
            canvas.drawText(memory, 520f, 226f, trTextBold)

            val secTitle = Paint().apply {
                color = Color.parseColor("#0F172A")
                textSize = 11f
                isFakeBoldText = true
                isAntiAlias = true
            }
            canvas.drawText("Metricas de Telemetria e Desempenho", 28f, 275f, secTitle)

            val cardBg = Paint().apply { color = Color.WHITE }
            val cardBorder = Paint().apply {
                color = Color.parseColor("#E2E8F0")
                style = Paint.Style.STROKE
                strokeWidth = 1f
            }

            canvas.drawRoundRect(RectF(28f, 290f, 155f, 345f), 8f, 8f, cardBg)
            canvas.drawRoundRect(RectF(28f, 290f, 155f, 345f), 8f, 8f, cardBorder)
            canvas.drawText("CONSUMO CPU", 38f, 308f, metaPaint)
            val valPaint = Paint().apply {
                color = Color.parseColor("#0284C7")
                textSize = 14f
                isFakeBoldText = true
                isAntiAlias = true
            }
            canvas.drawText(cpu, 38f, 332f, valPaint)

            canvas.drawRoundRect(RectF(165f, 290f, 292f, 345f), 8f, 8f, cardBg)
            canvas.drawRoundRect(RectF(165f, 290f, 292f, 345f), 8f, 8f, cardBorder)
            canvas.drawText("MEMORIA ALOCADA", 175f, 308f, metaPaint)
            canvas.drawText(memory, 175f, 332f, valPaint)

            canvas.drawRoundRect(RectF(302f, 290f, 429f, 345f), 8f, 8f, cardBg)
            canvas.drawRoundRect(RectF(302f, 290f, 429f, 345f), 8f, 8f, cardBorder)
            canvas.drawText("SLA UPTIME", 312f, 308f, metaPaint)
            val slaPaint = Paint().apply {
                color = Color.parseColor("#16A34A")
                textSize = 14f
                isFakeBoldText = true
                isAntiAlias = true
            }
            canvas.drawText(sla, 312f, 332f, slaPaint)

            canvas.drawRoundRect(RectF(439f, 290f, 567f, 345f), 8f, 8f, cardBg)
            canvas.drawRoundRect(RectF(439f, 290f, 567f, 345f), 8f, 8f, cardBorder)
            canvas.drawText("SEMAFORO ATIVO", 449f, 308f, metaPaint)
            canvas.drawCircle(453f, 328f, 4f, dotPaint)
            canvas.drawText(statusText, 462f, 332f, statusPaint)

            canvas.drawText("Parecer Tecnico da Infraestrutura", 28f, 380f, secTitle)
            val conclusionBox = RectF(28f, 395f, 567f, 475f)
            canvas.drawRoundRect(conclusionBox, 8f, 8f, cardBg)
            canvas.drawRoundRect(conclusionBox, 8f, 8f, cardBorder)

            val conclPaint = Paint().apply {
                color = Color.parseColor("#475569")
                textSize = 8.5f
                isAntiAlias = true
            }
            canvas.drawText("1. A instancia analisada opera em conformidade com as politicas corporativas de governanca multi-cloud.", 38f, 418f, conclPaint)
            canvas.drawText("2. Nivel de servico (SLA) registrado dentro dos parametros aceitaveis de disponibilidade continua.", 38f, 438f, conclPaint)
            canvas.drawText("3. Relatorio digital emitido pelo CloudWatch Dashboard (Sprint 3) com chancela tecnica de auditoria.", 38f, 458f, conclPaint)

            val footerPaint = Paint().apply {
                color = Color.parseColor("#94A3B8")
                textSize = 8f
                isAntiAlias = true
            }
            val dividerPaint = Paint().apply {
                color = Color.parseColor("#CBD5E1")
                strokeWidth = 0.8f
            }
            canvas.drawLine(28f, 790f, 567f, 790f, dividerPaint)
            canvas.drawText("CloudWatch Dashboard - FATEC Sao Jose dos Campos (4o DSM) - Prof. Dr. Eng. Gerson Penha", 28f, 808f, footerPaint)
            canvas.drawText("Pagina 1 de 1 - Formato A4 Corporativo", 410f, 808f, footerPaint)

            document.finishPage(page)

            val fileName = "CloudWatch_Relatorio_${System.currentTimeMillis()}.pdf"
            val outputFile = File(reactContext.cacheDir, fileName)
            FileOutputStream(outputFile).use { fos ->
                document.writeTo(fos)
            }
            document.close()

            val result = Arguments.createMap()
            result.putString("uri", "file://" + outputFile.absolutePath)
            result.putString("filePath", outputFile.absolutePath)
            promise.resolve(result)
        } catch (e: Exception) {
            promise.reject("PDF_ERROR", "Falha ao gerar PDF nativo: " + e.message, e)
        }
    }

    /**
     * US18 - Gera Relatorio Executivo Consolidado Multi-Cloud em A4 (.pdf)
     * Contendo: Cabecalho Corporativo, Quadro SLA (OCI / AWS / GCP / Global),
     * Inventario Atual com Semaforo de Saude e Trilha Recente de Auditoria.
     */
    @ReactMethod
    fun printConsolidatedReportAsync(options: ReadableMap, promise: Promise) {
        try {
            val auditor = if (options.hasKey("auditor")) options.getString("auditor") ?: "Auditor CloudWatch" else "Auditor CloudWatch"
            val globalSla = if (options.hasKey("globalSla")) options.getString("globalSla") ?: "99.95%" else "99.95%"
            val ociSla = if (options.hasKey("ociSla")) options.getString("ociSla") ?: "N/D" else "N/D"
            val awsSla = if (options.hasKey("awsSla")) options.getString("awsSla") ?: "N/D" else "N/D"
            val gcpSla = if (options.hasKey("gcpSla")) options.getString("gcpSla") ?: "N/D" else "N/D"
            val incidents24h = if (options.hasKey("incidents24h")) options.getInt("incidents24h") else 0
            val totalActions = if (options.hasKey("totalActions")) options.getInt("totalActions") else 0

            val instancesArr = if (options.hasKey("instances")) options.getArray("instances") else null
            val auditArr = if (options.hasKey("auditLogs")) options.getArray("auditLogs") else null

            val document = PdfDocument()
            val pageInfo = PdfDocument.PageInfo.Builder(595, 842, 1).create()
            val page = document.startPage(pageInfo)
            val canvas = page.canvas

            // Header
            val headerPaint = Paint().apply { color = Color.parseColor("#0B1120") }
            canvas.drawRect(0f, 0f, 595f, 88f, headerPaint)
            val accentStripe = Paint().apply { color = Color.parseColor("#38BDF8") }
            canvas.drawRect(0f, 85f, 595f, 88f, accentStripe)

            val titlePaint = Paint().apply {
                color = Color.WHITE
                textSize = 14f
                isFakeBoldText = true
                isAntiAlias = true
            }
            val subPaint = Paint().apply {
                color = Color.parseColor("#93C5FD")
                textSize = 9f
                isAntiAlias = true
            }
            canvas.drawText("CloudWatch Dashboard - Relatorio Consolidado Multi-Cloud", 28f, 38f, titlePaint)
            canvas.drawText("Governanca, SLA Comparativo (OCI / AWS / GCP) e Trilha de Auditoria", 28f, 58f, subPaint)

            val bodyBg = Paint().apply { color = Color.parseColor("#F8FAFC") }
            canvas.drawRect(0f, 88f, 595f, 842f, bodyBg)

            val nowStr = SimpleDateFormat("dd/MM/yyyy 'as' HH:mm:ss", Locale.getDefault()).format(Date())
            val labelPaint = Paint().apply {
                color = Color.parseColor("#64748B")
                textSize = 8f
                isFakeBoldText = true
                isAntiAlias = true
            }
            val valSmallPaint = Paint().apply {
                color = Color.parseColor("#0F172A")
                textSize = 8.5f
                isAntiAlias = true
            }
            val secTitle = Paint().apply {
                color = Color.parseColor("#0F172A")
                textSize = 10f
                isFakeBoldText = true
                isAntiAlias = true
            }

            canvas.drawText("EMISSAO: $nowStr", 28f, 110f, valSmallPaint)
            canvas.drawText("AUDITOR: $auditor", 225f, 110f, valSmallPaint)
            canvas.drawText("INCIDENTES 24H: $incidents24h | ACOES: $totalActions", 415f, 110f, valSmallPaint)

            // Section 1: Quadro Comparativo de SLA Multi-Cloud
            canvas.drawText("1. QUADRO COMPARATIVO DE DISPONIBILIDADE (SLA MULTI-CLOUD)", 28f, 134f, secTitle)
            val cardBg = Paint().apply { color = Color.WHITE }
            val cardStroke = Paint().apply {
                color = Color.parseColor("#CBD5E1")
                style = Paint.Style.STROKE
                strokeWidth = 1f
            }

            val slaCards = listOf(
                Triple("ORACLE OCI", ociSla, "#C74634"),
                Triple("AMAZON AWS", awsSla, "#D97706"),
                Triple("GOOGLE GCP", gcpSla, "#2563EB"),
                Triple("SLA GLOBAL", globalSla, "#16A34A")
            )
            var cardX = 28f
            for ((cardTitle, cardVal, hexColor) in slaCards) {
                val rect = RectF(cardX, 142f, cardX + 127f, 192f)
                canvas.drawRoundRect(rect, 6f, 6f, cardBg)
                canvas.drawRoundRect(rect, 6f, 6f, cardStroke)
                canvas.drawText(cardTitle, cardX + 10f, 159f, labelPaint)
                val kpiPaint = Paint().apply {
                    color = Color.parseColor(hexColor)
                    textSize = 13f
                    isFakeBoldText = true
                    isAntiAlias = true
                }
                canvas.drawText(cardVal, cardX + 10f, 181f, kpiPaint)
                cardX += 137f
            }

            // Section 2: Inventario Atual com Semaforo de Saude
            canvas.drawText("2. INVENTARIO MULTI-CLOUD E SEMAFORO DE SAUDE", 28f, 214f, secTitle)
            val thBg = Paint().apply { color = Color.parseColor("#1E293B") }
            canvas.drawRoundRect(RectF(28f, 222f, 567f, 244f), 4f, 4f, thBg)
            val thPaint = Paint().apply {
                color = Color.WHITE
                textSize = 7.8f
                isFakeBoldText = true
                isAntiAlias = true
            }
            canvas.drawText("RECURSO", 36f, 236f, thPaint)
            canvas.drawText("NUVEM", 195f, 236f, thPaint)
            canvas.drawText("REGIAO / ZONA", 248f, 236f, thPaint)
            canvas.drawText("ESTADO", 355f, 236f, thPaint)
            canvas.drawText("CPU / RAM", 430f, 236f, thPaint)
            canvas.drawText("SAUDE", 502f, 236f, thPaint)

            var curY = 248f
            val maxInstRows = minOf(instancesArr?.size() ?: 0, 8)
            if (maxInstRows == 0) {
                canvas.drawText("Nenhuma instancia ativa registrada no momento da emissao.", 36f, curY + 14f, valSmallPaint)
                curY += 26f
            } else {
                for (i in 0 until maxInstRows) {
                    val item = instancesArr?.getMap(i) ?: continue
                    val rowRect = RectF(28f, curY, 567f, curY + 22f)
                    canvas.drawRect(rowRect, cardBg)
                    canvas.drawRect(rowRect, cardStroke)

                    val rName = (item.getString("name") ?: "Instancia").take(25)
                    val rProv = item.getString("provider") ?: "OCI"
                    val rReg = (item.getString("region") ?: "-").take(17)
                    val rState = item.getString("lifecycleState") ?: "RUNNING"
                    val rCpu = item.getString("cpu") ?: "0%"
                    val rMem = item.getString("memory") ?: "0%"
                    val rStatus = item.getString("status") ?: "HEALTHY"

                    canvas.drawText(rName, 36f, curY + 14f, valSmallPaint)
                    canvas.drawText(rProv, 195f, curY + 14f, valSmallPaint)
                    canvas.drawText(rReg, 248f, curY + 14f, valSmallPaint)
                    canvas.drawText(rState, 355f, curY + 14f, valSmallPaint)
                    canvas.drawText("$rCpu / $rMem", 430f, curY + 14f, valSmallPaint)

                    val sColor = resolveStatusColor(rStatus)
                    val sDot = Paint().apply { color = sColor; isAntiAlias = true }
                    val sTxt = Paint().apply { color = sColor; textSize = 7.5f; isFakeBoldText = true; isAntiAlias = true }
                    canvas.drawCircle(505f, curY + 11f, 3f, sDot)
                    canvas.drawText(resolveStatusLabel(rStatus), 512f, curY + 14f, sTxt)
                    curY += 23f
                }
            }

            // Section 3: Trilha de Auditoria Operacional
            curY += 18f
            canvas.drawText("3. TRILHA RECENTE DE AUDITORIA OPERACIONAL (START / STOP / REBOOT / EXPORT)", 28f, curY, secTitle)
            curY += 8f
            canvas.drawRoundRect(RectF(28f, curY, 567f, curY + 22f), 4f, 4f, thBg)
            canvas.drawText("DATA / HORA", 36f, curY + 14f, thPaint)
            canvas.drawText("NUVEM", 140f, curY + 14f, thPaint)
            canvas.drawText("RECURSO", 188f, curY + 14f, thPaint)
            canvas.drawText("ACAO", 320f, curY + 14f, thPaint)
            canvas.drawText("STATUS", 405f, curY + 14f, thPaint)
            canvas.drawText("TRACE ID", 468f, curY + 14f, thPaint)
            curY += 25f

            val maxAuditRows = minOf(auditArr?.size() ?: 0, 10)
            if (maxAuditRows == 0) {
                canvas.drawText("Nenhum evento operacional registrado na trilha ate o momento.", 36f, curY + 14f, valSmallPaint)
            } else {
                for (i in 0 until maxAuditRows) {
                    if (curY > 760f) break
                    val log = auditArr?.getMap(i) ?: continue
                    val rowRect = RectF(28f, curY, 567f, curY + 21f)
                    canvas.drawRect(rowRect, cardBg)
                    canvas.drawRect(rowRect, cardStroke)

                    val lTime = (log.getString("timestamp") ?: "-").take(19)
                    val lProv = log.getString("provider") ?: "OCI"
                    val lInst = (log.getString("instanceName") ?: "-").take(20)
                    val lAct = log.getString("action") ?: "-"
                    val lStat = log.getString("status") ?: "SUCCESS"
                    val lTrace = (log.getString("traceId") ?: "-").take(14)

                    canvas.drawText(lTime, 36f, curY + 14f, valSmallPaint)
                    canvas.drawText(lProv, 140f, curY + 14f, valSmallPaint)
                    canvas.drawText(lInst, 188f, curY + 14f, valSmallPaint)
                    canvas.drawText(lAct, 320f, curY + 14f, valSmallPaint)

                    val stPaint = Paint().apply {
                        color = if (lStat == "SUCCESS") Color.parseColor("#16A34A") else Color.parseColor("#DC2626")
                        textSize = 7.8f
                        isFakeBoldText = true
                        isAntiAlias = true
                    }
                    canvas.drawText(lStat, 405f, curY + 14f, stPaint)
                    canvas.drawText(lTrace, 468f, curY + 14f, valSmallPaint)
                    curY += 22f
                }
            }

            val footerPaint = Paint().apply {
                color = Color.parseColor("#94A3B8")
                textSize = 8f
                isAntiAlias = true
            }
            val dividerPaint = Paint().apply {
                color = Color.parseColor("#CBD5E1")
                strokeWidth = 0.8f
            }
            canvas.drawLine(28f, 795f, 567f, 795f, dividerPaint)
            canvas.drawText("CloudWatch Dashboard - FATEC Sao Jose dos Campos (4o DSM) - Auditoria Multi-Cloud", 28f, 812f, footerPaint)
            canvas.drawText("Formato A4 Executivo", 465f, 812f, footerPaint)

            document.finishPage(page)

            val fileName = "CloudWatch_Auditoria_MultiCloud_${System.currentTimeMillis()}.pdf"
            val outputFile = File(reactContext.cacheDir, fileName)
            FileOutputStream(outputFile).use { fos ->
                document.writeTo(fos)
            }
            document.close()

            val result = Arguments.createMap()
            result.putString("uri", "file://" + outputFile.absolutePath)
            result.putString("filePath", outputFile.absolutePath)
            promise.resolve(result)
        } catch (e: Exception) {
            promise.reject("PDF_CONSOLIDATED_ERROR", "Falha ao gerar PDF consolidado: " + e.message, e)
        }
    }

    /**
     * US18 - Grava arquivo .csv UTF-8 com BOM no cacheDir e compartilha via FileProvider
     */
    @ReactMethod
    fun exportAndShareCsvAsync(fileName: String, csvContent: String, title: String, promise: Promise) {
        try {
            val safeName = fileName.replace(Regex("[^a-zA-Z0-9._-]"), "_").let {
                if (it.endsWith(".csv")) it else "$it.csv"
            }
            val outputFile = File(reactContext.cacheDir, safeName)
            val utf8WithBom = "\uFEFF" + csvContent
            outputFile.writeText(utf8WithBom, Charsets.UTF_8)

            val context = reactApplicationContext
            val contentUri: Uri = FileProvider.getUriForFile(
                context,
                "${context.packageName}.fileprovider",
                outputFile
            )

            val sendIntent = Intent(Intent.ACTION_SEND).apply {
                type = "text/csv"
                putExtra(Intent.EXTRA_STREAM, contentUri)
                putExtra(Intent.EXTRA_SUBJECT, title)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }

            val chooser = Intent.createChooser(sendIntent, title).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }

            val currentActivity = currentActivity
            if (currentActivity != null) {
                currentActivity.startActivity(chooser)
            } else {
                context.startActivity(chooser)
            }

            val result = Arguments.createMap().apply {
                putString("uri", "file://" + outputFile.absolutePath)
                putString("filePath", outputFile.absolutePath)
            }
            promise.resolve(result)
        } catch (e: Exception) {
            promise.reject("CSV_EXPORT_ERROR", "Falha ao exportar planilha CSV: " + e.message, e)
        }
    }

    @ReactMethod
    fun sharePdf(filePathOrUri: String, title: String, promise: Promise) {
        try {
            val cleanPath = filePathOrUri.removePrefix("file://")
            val file = File(cleanPath)
            if (!file.exists()) {
                promise.reject("FILE_NOT_FOUND", "Arquivo PDF nao encontrado: $cleanPath")
                return
            }

            val context = reactApplicationContext
            val contentUri: Uri = FileProvider.getUriForFile(
                context,
                "${context.packageName}.fileprovider",
                file
            )

            val sendIntent = Intent(Intent.ACTION_SEND).apply {
                type = "application/pdf"
                putExtra(Intent.EXTRA_STREAM, contentUri)
                putExtra(Intent.EXTRA_SUBJECT, title)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }

            val chooser = Intent.createChooser(sendIntent, title).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }

            val currentActivity = currentActivity
            if (currentActivity != null) {
                currentActivity.startActivity(chooser)
            } else {
                context.startActivity(chooser)
            }

            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("SHARE_ERROR", "Falha ao compartilhar PDF: " + e.message, e)
        }
    }
}
