package eval;

import com.epam.healenium.SelfHealingDriver;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.openqa.selenium.*;
import org.openqa.selenium.chrome.ChromeDriver;
import org.openqa.selenium.chrome.ChromeOptions;

import java.io.File;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;

/**
 * For each scenario: load the 'before' page and find the element with its locator
 * (Healenium stores the element's DOM path in hlm-backend), switch the server to the
 * 'after' page at the same URL, and call findElement again so the real Healenium
 * healing runs. Records what Healenium returned, whether it is the intended element
 * (ground truth from scenarios.json), and healguard fingerprints of both elements.
 */
public class RunEval {
    static final HttpClient HTTP = HttpClient.newBuilder().proxy(HttpClient.Builder.NO_PROXY).build();

    static void phase(String base, String p) throws Exception {
        HTTP.send(HttpRequest.newBuilder(URI.create(base + "/phase/" + p)).build(), HttpResponse.BodyHandlers.ofString());
    }

    static By by(JsonNode loc) {
        String v = loc.get("value").asText();
        switch (loc.get("by").asText()) {
            case "id": return By.id(v);
            case "xpath": return By.xpath(v);
            case "css": return By.cssSelector(v);
            default: throw new IllegalArgumentException(loc.toString());
        }
    }

    public static void main(String[] args) throws Exception {
        String root = args.length > 0 ? args[0] : "..";
        String base = args.length > 1 ? args[1] : "http://127.0.0.1:8099";
        String out = args.length > 2 ? args[2] : root + "/raw/healenium_run.json";
        String only = args.length > 3 ? args[3] : null; // run a single scenario id
        ObjectMapper om = new ObjectMapper();
        JsonNode scenarios = om.readTree(new File(root, "scenarios.json"));
        String capture;
        try (InputStream in = RunEval.class.getResourceAsStream("/capture.js")) {
            capture = new String(in.readAllBytes(), StandardCharsets.UTF_8);
        }

        ChromeOptions opts = new ChromeOptions();
        opts.addArguments("--headless=new", "--no-sandbox", "--disable-dev-shm-usage", "--window-size=1280,900", "--no-proxy-server");
        WebDriver delegate = new ChromeDriver(opts);
        SelfHealingDriver driver = SelfHealingDriver.create(delegate);
        JavascriptExecutor js = (JavascriptExecutor) delegate;
        ArrayNode results = om.createArrayNode();
        try {
            for (JsonNode s : scenarios) {
                String id = s.get("id").asText();
                if (only != null && !only.equals(id)) continue;
                ObjectNode r = om.createObjectNode();
                r.put("id", id); r.put("expected", s.get("expected").asText());
                r.set("locator", s.get("locator"));
                String url = base + "/app/" + id + "/";
                By locator = by(s.get("locator"));

                // 1. Before: locator works; Healenium records the element.
                phase(base, "before");
                driver.get(url);
                WebElement orig = driver.findElement(locator);
                r.set("before_fp", om.readTree((String) js.executeScript(capture, orig)));
                r.put("before_html", (String) js.executeScript("return arguments[0].outerHTML", orig));
                Thread.sleep(1500); // let healenium-web finish saving the reference path

                // 2. After: same URL, new DOM. Locator is broken; Healenium heals or throws.
                phase(base, "after");
                driver.get(url);
                boolean rawFound = !delegate.findElements(locator).isEmpty();
                r.put("locator_still_matches_without_healing", rawFound);
                try {
                    WebElement healed = driver.findElement(locator);
                    r.put("healed", true);
                    r.put("after_html", (String) js.executeScript("return arguments[0].outerHTML.replace(' style=\"border: 3px solid red;\"', '')", healed));
                    r.set("after_fp", om.readTree((String) js.executeScript(capture, healed)));
                    JsonNode t = s.get("truth_after");
                    boolean correct = t != null && !t.isNull() &&
                        (Boolean) js.executeScript("return arguments[0] === document.querySelector(arguments[1])", healed, t.asText());
                    r.put("picked_intended_element", correct);
                } catch (NoSuchElementException e) {
                    r.put("healed", false);
                    r.put("exception", e.getClass().getSimpleName() + ": " + e.getMessage().split("\n")[0]);
                }
                results.add(r);
                System.out.println("RESULT " + id + " healed=" + r.get("healed") + " correct=" + r.path("picked_intended_element") + " -> " + r.path("after_html").asText(""));
            }
        } finally {
            driver.quit();
        }
        om.writerWithDefaultPrettyPrinter().writeValue(new File(out), results);
    }
}
