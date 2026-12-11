// Writes healguard's real in-page fingerprint function (dist/fingerprint.js, v0.2.0)
// to a standalone script that Selenium can inject with executeScript.
const path = process.argv[2] || '/home/claude/healguard';
const { captureInPage } = require(path + '/dist/fingerprint.js');
const pkg = require(path + '/package.json');
require('fs').writeFileSync(__dirname + '/harness/src/main/resources/capture.js',
  `// generated from healguard@${pkg.version} dist/fingerprint.js captureInPage\nvar captureInPage = ${captureInPage.toString()};\nreturn JSON.stringify(captureInPage(arguments[0]));\n`);
console.log('healguard', pkg.version);
