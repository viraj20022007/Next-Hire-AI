# Common C Programs

This page contains beginner-friendly C programming problems.

## 1. Hello World

```c
#include <stdio.h>

int main() {

    printf("Hello, World!");

    return 0;
}
```

## 2. Add Two Numbers

```c
#include <stdio.h>

int main() {

    int a = 10;
    int b = 20;

    printf("Sum = %d", a + b);

    return 0;
}
```

## 3. Check Even or Odd

```c
#include <stdio.h>

int main() {

    int n;

    scanf("%d", &n);

    if (n % 2 == 0) {
        printf("Even");
    } else {
        printf("Odd");
    }

    return 0;
}
```

## 4. Find Largest of Two Numbers

```c
#include <stdio.h>

int main() {

    int a, b;

    scanf("%d %d", &a, &b);

    if (a > b) {
        printf("%d", a);
    } else {
        printf("%d", b);
    }

    return 0;
}
```

## 5. Factorial

```c
#include <stdio.h>

int main() {

    int n;
    unsigned long long factorial = 1;

    scanf("%d", &n);

    if (n < 0) {
        printf("Factorial is not defined for negative integers.");
        return 0;
    }

    for (int i = 1; i <= n; i++) {
        factorial *= i;
    }

    printf("%llu", factorial);

    return 0;
}
```

## 6. Reverse a Number

```c
#include <stdio.h>

int main() {

    int n;
    int reversed = 0;

    scanf("%d", &n);

    while (n != 0) {

        int digit = n % 10;

        reversed = reversed * 10 + digit;

        n /= 10;
    }

    printf("%d", reversed);

    return 0;
}
```

## 7. Check Prime Number

```c
#include <stdio.h>

int main() {

    int n;
    int isPrime = 1;

    scanf("%d", &n);

    if (n < 2) {
        isPrime = 0;
    }

    for (int i = 2; i <= n / i; i++) {

        if (n % i == 0) {
            isPrime = 0;
            break;
        }
    }

    if (isPrime) {
        printf("Prime");
    } else {
        printf("Not Prime");
    }

    return 0;
}
```

## 8. Fibonacci Series

```c
#include <stdio.h>

int main() {

    int n;
    long long a = 0;
    long long b = 1;

    scanf("%d", &n);

    for (int i = 0; i < n; i++) {

        printf("%lld ", a);

        long long next = a + b;

        a = b;
        b = next;
    }

    return 0;
}
```

## 9. Sum of Array Elements

```c
#include <stdio.h>

int main() {

    int numbers[] = {10, 20, 30, 40, 50};

    int sum = 0;

    size_t count = sizeof(numbers) / sizeof(numbers[0]);

    for (size_t i = 0; i < count; i++) {
        sum += numbers[i];
    }

    printf("Sum = %d", sum);

    return 0;
}
```

## 10. Largest Element in an Array

```c
#include <stdio.h>

int main() {

    int numbers[] = {10, 45, 23, 78, 12};

    size_t count = sizeof(numbers) / sizeof(numbers[0]);

    int largest = numbers[0];

    for (size_t i = 1; i < count; i++) {

        if (numbers[i] > largest) {
            largest = numbers[i];
        }
    }

    printf("Largest = %d", largest);

    return 0;
}
```

## Practice

Try solving these without looking at the solution:

1. Check whether a number is a palindrome.
2. Find the second-largest element in an array.
3. Count vowels in a string.
4. Sort an array.
5. Search for an element using linear search.
6. Implement binary search.
7. Multiply two matrices.
8. Transpose a matrix.
9. Swap two numbers using pointers.
10. Create a student management program using structures.