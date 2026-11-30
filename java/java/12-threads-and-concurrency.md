# Threads and Concurrency

A task can be represented with `Runnable`.

```java
Thread t = new Thread(() -> System.out.println("Work"));
t.start();
```

`start()` creates a new thread of execution; calling `run()` directly is an ordinary method call.

`synchronized` provides monitor-based mutual exclusion. Concurrency requires care with shared mutable state.
