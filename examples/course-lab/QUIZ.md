# Quiz: false heals (10 questions, 10 minutes)

One answer per question unless it says otherwise.

**1.** A self-healing tool repairs a locator and the test passes. What do you know for certain?
a) The right element was used
b) The feature works
c) The assertions were true after some element was used
d) The release has no bugs

**2.** Which is a false heal?
a) A test fails because an id changed
b) A tool replaces `#save` with the Cancel button and the test goes on
c) A tool finds no similar element and stops
d) A test fails because the server is down

**3.** In release 2 all six tests failed, but every feature worked. What did the failures show?
a) Six bugs
b) That the locators depended on markup that changed
c) That the assertions were too strong
d) That the tests ran too fast

**4.** The healer chose the button of the Cedar pencil set instead of the Pine notebook. What decided it?
a) The text of the button
b) The CSS class
c) The position on the page
d) The price

**5.** "We only accept heals with a similarity above 0.7." In this lab, what would that rule do?
a) Block all wrong heals
b) Accept two wrong heals and block two right ones
c) Accept only right heals
d) Block every heal

**6.** The test "saving a new address closes the dialog" passed after a click on Cancel. What is the best fix?
a) A longer timeout
b) Retry the test
c) Check that the page shows the new address
d) Check that the dialog has the right title

**7.** healguard reported `different` when "Checkout" became "Place order". This is
a) a miss
b) a false alarm
c) a caught false heal
d) a crash

**8.** healguard reported `same` for the invoice link of order 1002. Why?
a) It compares link paths and ignores the query string
b) It does not support links
c) The invoice page was not loaded
d) The healer told it to

**9.** Why should the checker use other evidence than the healer did?
a) To run faster
b) Because a judge that uses the same signals tends to repeat the same mistake
c) Because browsers require it
d) To avoid saving files

**10.** (Short answer, two sentences at most.) A teammate says: "Turn the checker off, it blocked a good release today." Give one argument for keeping it and one change that would make it less annoying.
