import com.sun.jdi.*;
import com.sun.jdi.connect.*;
import com.sun.jdi.event.*;
import com.sun.jdi.request.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;

/**
 * Isolated JVM JDI tracer for Visual Code Thinking (JDK 21).
 * Usage: java JavaJdiTracer <classPathDir> <mainClassName> <sourceFileName> <stdinFile> <maxFrames> <timeoutMs>
 */
public class JavaJdiTracer {
    private static boolean isSystemClass(String name) {
        return name.startsWith("java.")
            || name.startsWith("javax.")
            || name.startsWith("jdk.")
            || name.startsWith("sun.")
            || name.startsWith("com.sun.");
    }

    private static String escapeJson(String s) {
        if (s == null) return "";
        StringBuilder sb = new StringBuilder(s.length() + 16);
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"' -> sb.append("\\\"");
                case '\\' -> sb.append("\\\\");
                case '\b' -> sb.append("\\b");
                case '\f' -> sb.append("\\f");
                case '\n' -> sb.append("\\n");
                case '\r' -> sb.append("\\r");
                case '\t' -> sb.append("\\t");
                default -> {
                    if (c < 0x20) sb.append(String.format("\\u%04x", (int) c));
                    else sb.append(c);
                }
            }
        }
        return sb.toString();
    }

    private static class VarSnap {
        String name;
        String type;
        String display;
        String jsonValue;
        boolean isSeq;
        List<String[]> seqItems; // [valueJson, display, type]
        int length;
    }

    private static VarSnap snapshotValue(String name, String declType, Value val) {
        VarSnap snap = new VarSnap();
        snap.name = name;
        snap.type = declType != null ? declType : (val != null ? val.type().name() : "null");
        if (val == null) {
            snap.display = "null";
            snap.jsonValue = "null";
            return snap;
        }
        if (val instanceof BooleanValue bv) {
            snap.display = String.valueOf(bv.value());
            snap.jsonValue = bv.value() ? "true" : "false";
        } else if (val instanceof IntegerValue iv) {
            snap.display = String.valueOf(iv.value());
            snap.jsonValue = String.valueOf(iv.value());
        } else if (val instanceof LongValue lv) {
            snap.display = String.valueOf(lv.value());
            snap.jsonValue = String.valueOf(lv.value());
        } else if (val instanceof DoubleValue dv) {
            snap.display = String.valueOf(dv.value());
            snap.jsonValue = Double.isFinite(dv.value()) ? String.valueOf(dv.value()) : ("\"" + dv.value() + "\"");
        } else if (val instanceof FloatValue fv) {
            snap.display = String.valueOf(fv.value());
            snap.jsonValue = Float.isFinite(fv.value()) ? String.valueOf(fv.value()) : ("\"" + fv.value() + "\"");
        } else if (val instanceof CharValue cv) {
            snap.display = "'" + cv.value() + "'";
            snap.jsonValue = "\"" + escapeJson(String.valueOf(cv.value())) + "\"";
        } else if (val instanceof ByteValue byteV) {
            snap.display = String.valueOf(byteV.value());
            snap.jsonValue = String.valueOf(byteV.value());
        } else if (val instanceof ShortValue sv) {
            snap.display = String.valueOf(sv.value());
            snap.jsonValue = String.valueOf(sv.value());
        } else if (val instanceof StringReference sr) {
            String raw = sr.value();
            if (raw.length() > 160) raw = raw.substring(0, 160) + "...";
            snap.display = "\"" + raw + "\"";
            snap.jsonValue = "\"" + escapeJson(raw) + "\"";
        } else if (val instanceof ArrayReference arr) {
            snap.isSeq = true;
            snap.length = arr.length();
            int limit = Math.min(arr.length(), 40);
            snap.seqItems = new ArrayList<>();
            StringBuilder disp = new StringBuilder("[");
            StringBuilder jv = new StringBuilder("[");
            List<Value> elems = arr.getValues(0, limit);
            for (int i = 0; i < elems.size(); i++) {
                VarSnap child = snapshotValue(String.valueOf(i), null, elems.get(i));
                if (i > 0) {
                    disp.append(", ");
                    jv.append(",");
                }
                disp.append(child.display);
                jv.append(child.jsonValue);
                snap.seqItems.add(new String[]{child.jsonValue, child.display, child.type});
            }
            if (arr.length() > limit) disp.append(", ...");
            disp.append("]");
            jv.append("]");
            snap.display = disp.toString();
            snap.jsonValue = jv.toString();
        } else if (val instanceof ObjectReference obj) {
            String tname = obj.referenceType().name();
            String shortT = tname.contains(".") ? tname.substring(tname.lastIndexOf('.') + 1) : tname;
            snap.display = shortT + "@" + Long.toHexString(obj.uniqueID());
            snap.jsonValue = "\"" + escapeJson(snap.display) + "\"";
        } else {
            snap.display = val.toString();
            snap.jsonValue = "\"" + escapeJson(snap.display) + "\"";
        }
        return snap;
    }

    public static void main(String[] args) throws Exception {
        if (args.length < 6) {
            System.out.println("{\"status\":\"runtime_error\",\"total_steps\":0,\"frames\":[],\"final_output\":\"\",\"error\":{\"type\":\"TracerUsage\",\"message\":\"Missing arguments\"}}");
            return;
        }
        String cpDir = args[0];
        String mainClass = args[1];
        String srcFileName = args[2];
        Path stdinFile = Paths.get(args[3]);
        int maxFrames = Math.max(1, Math.min(300, Integer.parseInt(args[4])));
        long timeoutMs = Long.parseLong(args[5]);

        long startMs = System.currentTimeMillis();
        String stdinText = Files.exists(stdinFile) ? Files.readString(stdinFile, StandardCharsets.UTF_8) : "";
        Path srcPath = Paths.get(cpDir, srcFileName);
        List<String> srcLines = Files.exists(srcPath) ? Files.readAllLines(srcPath, StandardCharsets.UTF_8) : List.of();

        LaunchingConnector connector = Bootstrap.virtualMachineManager().defaultConnector();
        Map<String, Connector.Argument> connArgs = connector.defaultArguments();
        connArgs.get("main").setValue(mainClass);
        connArgs.get("options").setValue("-Xmx96m -cp \"" + cpDir + "\"");

        VirtualMachine vm = connector.launch(connArgs);
        Process childProc = vm.process();

        // Feed stdin cleanly and close stdin stream so Scanner hits EOF rather than hanging
        try (OutputStream os = childProc.getOutputStream()) {
            os.write(stdinText.getBytes(StandardCharsets.UTF_8));
            os.flush();
        }

        StringBuffer outBuf = new StringBuffer();
        StringBuffer errBuf = new StringBuffer();
        Thread outThread = new Thread(() -> {
            try (BufferedReader br = new BufferedReader(new InputStreamReader(childProc.getInputStream(), StandardCharsets.UTF_8))) {
                char[] buf = new char[512];
                int n;
                while ((n = br.read(buf)) != -1) {
                    if (outBuf.length() < 32768) outBuf.append(buf, 0, Math.min(n, 32768 - outBuf.length()));
                }
            } catch (IOException ignored) {}
        });
        Thread errThread = new Thread(() -> {
            try (BufferedReader br = new BufferedReader(new InputStreamReader(childProc.getErrorStream(), StandardCharsets.UTF_8))) {
                char[] buf = new char[512];
                int n;
                while ((n = br.read(buf)) != -1) {
                    if (errBuf.length() < 16384) errBuf.append(buf, 0, Math.min(n, 16384 - errBuf.length()));
                }
            } catch (IOException ignored) {}
        });
        outThread.start();
        errThread.start();

        EventRequestManager erm = vm.eventRequestManager();
        ClassPrepareRequest cpr = erm.createClassPrepareRequest();
        cpr.addClassFilter(mainClass);
        cpr.enable();

        ExceptionRequest er = erm.createExceptionRequest(null, false, true);
        er.addClassExclusionFilter("java.*");
        er.addClassExclusionFilter("javax.*");
        er.addClassExclusionFilter("jdk.*");
        er.addClassExclusionFilter("sun.*");
        er.enable();

        List<String> framesJson = new ArrayList<>();
        Map<String, VarSnap> prevVars = new LinkedHashMap<>();
        String prevOut = "";
        String status = "completed";
        boolean truncated = false;
        String limitReason = null;
        String errType = null;
        String errMsg = null;
        Integer errLine = null;
        Map<Integer, Integer> loopCounts = new HashMap<>();

        EventQueue eq = vm.eventQueue();
        boolean running = true;
        while (running) {
            if (System.currentTimeMillis() - startMs > timeoutMs) {
                status = "timeout";
                truncated = true;
                limitReason = "Java execution trace exceeded time limit.";
                try { vm.exit(1); } catch (Exception ignored) {}
                break;
            }
            EventSet eventSet = eq.remove(250);
            if (eventSet == null) continue;
            for (Event event : eventSet) {
                if (event instanceof VMDeathEvent || event instanceof VMDisconnectEvent) {
                    running = false;
                    break;
                }
                if (event instanceof ClassPrepareEvent cpe) {
                    StepRequest sr = erm.createStepRequest(cpe.thread(), StepRequest.STEP_LINE, StepRequest.STEP_INTO);
                    sr.addClassExclusionFilter("java.*");
                    sr.addClassExclusionFilter("javax.*");
                    sr.addClassExclusionFilter("jdk.*");
                    sr.addClassExclusionFilter("sun.*");
                    sr.addClassExclusionFilter("com.sun.*");
                    sr.enable();
                } else if (event instanceof ExceptionEvent ee) {
                    Location loc = ee.location();
                    errType = ee.exception().referenceType().name();
                    if (errType.contains(".")) errType = errType.substring(errType.lastIndexOf('.') + 1);
                    errMsg = errType;
                    errLine = loc != null ? loc.lineNumber() : null;
                    status = "runtime_error";
                } else if (event instanceof StepEvent se) {
                    Location loc = se.location();
                    String clsName = loc.declaringType().name();
                    if (isSystemClass(clsName)) {
                        continue;
                    }
                    if (framesJson.size() >= maxFrames) {
                        status = "truncated";
                        truncated = true;
                        limitReason = "Maximum trace limit of " + maxFrames + " steps reached.";
                        running = false;
                        try { vm.exit(0); } catch (Exception ignored) {}
                        break;
                    }
                    int lineNum = loc.lineNumber();
                    String funcName = loc.method().name();
                    ThreadReference tr = se.thread();
                    List<String> callStackJson = new ArrayList<>();
                    Map<String, VarSnap> curVars = new LinkedHashMap<>();
                    List<String> changed = new ArrayList<>();
                    try {
                        List<StackFrame> stack = tr.frames();
                        for (StackFrame sf : stack) {
                            String sfCls = sf.location().declaringType().name();
                            if (isSystemClass(sfCls)) continue;
                            String mname = sf.location().method().name();
                            int ln = sf.location().lineNumber();
                            callStackJson.add("{\"function\":\"" + escapeJson(mname) + "\",\"line\":" + ln + ",\"localsCount\":0}");
                        }
                        if (!stack.isEmpty()) {
                            StackFrame top = stack.get(0);
                            List<LocalVariable> vis = top.visibleVariables();
                            Map<LocalVariable, Value> vals = top.getValues(vis);
                            for (LocalVariable lv : vis) {
                                if ("args".equals(lv.name()) && framesJson.isEmpty()) {
                                    // Keep args visible cleanly too
                                }
                                VarSnap vs = snapshotValue(lv.name(), lv.typeName(), vals.get(lv));
                                curVars.put(lv.name(), vs);
                                VarSnap pv = prevVars.get(lv.name());
                                if (pv == null || !pv.display.equals(vs.display)) {
                                    changed.add(lv.name());
                                }
                            }
                        }
                    } catch (AbsentInformationException | IncompatibleThreadStateException ignored) {}

                    // Allow child IO reader thread a tiny moment to flush stdout written right before step
                    Thread.sleep(2);
                    String curOut = outBuf.toString();
                    String outDelta = curOut.length() >= prevOut.length() ? curOut.substring(prevOut.length()) : "";
                    String lineTxt = (lineNum >= 1 && lineNum <= srcLines.size()) ? srcLines.get(lineNum - 1) : "";
                    String trimmed = lineTxt.trim();

                    String loopJson = "null";
                    if (trimmed.startsWith("for ") || trimmed.startsWith("for(") || trimmed.startsWith("while ") || trimmed.startsWith("while(")) {
                        int iter = loopCounts.getOrDefault(lineNum, 0) + 1;
                        loopCounts.put(lineNum, iter);
                        String lt = trimmed.startsWith("while") ? "while" : "for";
                        loopJson = "{\"line\":" + lineNum + ",\"loopType\":\"" + lt + "\",\"iteration\":" + iter + ",\"target\":null,\"targetValue\":null}";
                    }

                    StringBuilder varsSb = new StringBuilder("{");
                    int vi = 0;
                    for (VarSnap vs : curVars.values()) {
                        if (vi++ > 0) varsSb.append(",");
                        VarSnap pv = prevVars.get(vs.name);
                        boolean ch = pv == null || !pv.display.equals(vs.display);
                        varsSb.append("\"").append(escapeJson(vs.name)).append("\":{")
                              .append("\"name\":\"").append(escapeJson(vs.name)).append("\",")
                              .append("\"type\":\"").append(escapeJson(vs.type)).append("\",")
                              .append("\"value\":").append(vs.jsonValue).append(",")
                              .append("\"display\":\"").append(escapeJson(vs.display)).append("\",")
                              .append("\"changed\":").append(ch ? "true" : "false").append(",")
                              .append("\"previousDisplay\":").append(pv != null && ch ? "\"" + escapeJson(pv.display) + "\"" : "null").append(",")
                              .append("\"previousType\":").append(pv != null && ch ? "\"" + escapeJson(pv.type) + "\"" : "null");
                        if (vs.isSeq && vs.seqItems != null) {
                            varsSb.append(",\"isSequence\":true,\"length\":").append(vs.length).append(",\"items\":[");
                            for (int k = 0; k < vs.seqItems.size(); k++) {
                                String[] it = vs.seqItems.get(k);
                                if (k > 0) varsSb.append(",");
                                varsSb.append("{\"index\":").append(k)
                                      .append(",\"value\":").append(it[0])
                                      .append(",\"display\":\"").append(escapeJson(it[1]))
                                      .append("\",\"type\":\"").append(escapeJson(it[2])).append("\"}");
                            }
                            varsSb.append("]");
                        }
                        varsSb.append("}");
                    }
                    varsSb.append("}");

                    StringBuilder chSb = new StringBuilder("[");
                    for (int ci = 0; ci < changed.size(); ci++) {
                        if (ci > 0) chSb.append(",");
                        chSb.append("\"").append(escapeJson(changed.get(ci))).append("\"");
                    }
                    chSb.append("]");

                    StringBuilder csSb = new StringBuilder("[");
                    for (int si = 0; si < callStackJson.size(); si++) {
                        if (si > 0) csSb.append(",");
                        csSb.append(callStackJson.get(si));
                    }
                    csSb.append("]");

                    int stepNum = framesJson.size() + 1;
                    framesJson.add(
                        "{\"step\":" + stepNum
                        + ",\"line\":" + (lineNum > 0 ? lineNum : "null")
                        + ",\"event\":\"line\""
                        + ",\"variables\":" + varsSb
                        + ",\"changedVariables\":" + chSb
                        + ",\"output\":\"" + escapeJson(curOut) + "\""
                        + ",\"outputDelta\":\"" + escapeJson(outDelta) + "\""
                        + ",\"status\":\"running\""
                        + ",\"functionName\":\"" + escapeJson(funcName) + "\""
                        + ",\"callStack\":" + csSb
                        + ",\"loopInfo\":" + loopJson
                        + ",\"conditionInfo\":null,\"arrayAccesses\":[],\"returnInfo\":null,\"exception\":null"
                        + ",\"sourceLineText\":\"" + escapeJson(lineTxt) + "\""
                        + ",\"note\":\"" + escapeJson("Line " + lineNum + ": " + trimmed) + "\"}"
                    );
                    prevVars = curVars;
                    prevOut = curOut;
                }
            }
            if (running) eventSet.resume();
        }

        outThread.join(1000);
        errThread.join(1000);
        String finalOut = outBuf.toString();
        String finalErr = errBuf.toString().trim();
        if (errType == null && !finalErr.isEmpty() && status.equals("completed")) {
            status = "runtime_error";
            errType = "JavaRuntimeError";
            errMsg = finalErr.lines().findFirst().orElse(finalErr);
        }
        long durMs = System.currentTimeMillis() - startMs;

        String errJson = errType != null
            ? "{\"type\":\"" + escapeJson(errType) + "\",\"message\":\"" + escapeJson(errMsg != null ? errMsg : finalErr) + "\",\"line\":" + (errLine != null ? errLine : "null") + "}"
            : "null";

        StringBuilder outJson = new StringBuilder();
        outJson.append("{")
               .append("\"status\":\"").append(status).append("\",")
               .append("\"total_steps\":").append(framesJson.size()).append(",")
               .append("\"frames\":[");
        for (int i = 0; i < framesJson.size(); i++) {
            if (i > 0) outJson.append(",");
            String f = framesJson.get(i);
            if (i == framesJson.size() - 1) {
                f = f.replace("\"status\":\"running\"", "\"status\":\"" + (status.equals("completed") ? "completed" : status) + "\"");
            }
            outJson.append(f);
        }
        outJson.append("],")
               .append("\"final_output\":\"").append(escapeJson(finalOut)).append("\",")
               .append("\"error\":").append(errJson).append(",")
               .append("\"duration_ms\":").append(durMs).append(",")
               .append("\"truncated\":").append(truncated ? "true" : "false").append(",")
               .append("\"limit_reason\":").append(limitReason != null ? "\"" + escapeJson(limitReason) + "\"" : "null").append(",")
               .append("\"max_frames\":").append(maxFrames)
               .append("}");
        System.out.println(outJson);
    }
}
