package com.example;

import java.util.List;
import java.util.*;

public class Calculator extends BaseCalculator {
    private int total;
    protected String label;
    static int instances;
    private int hidden;

    public Calculator() {
        total = 0;
    }

    /**
     * Adds two numbers.
     */
    @Deprecated
    public int add(int a, int b) {
        Runnable printer = () -> System.out.println(a);
        return a + b;
    }

    public static int twice(int x) {
        return 2 * x;
    }

    public void overloaded(int x) {
    }

    public void overloaded(long x) {
    }

    public void sameLine(int x) { } public void sameLine(String s) { }

    public void types(Person person, List<String> names, Map<String, Integer> counts, String text, Integer boxed) {
    }

    public <T extends Number> T generic(T value, List<? extends T> values) {
        return value;
    }

    public <T> void unboundedGeneric(T value) {
    }

    public void withArray(int[] values) {
    }

    public void withVarargs(int... values) {
    }

    public void withAnonymousAndLocalClass() {
        Runnable task = new Runnable() {
            @Override
            public void run() {
                System.out.println("anonymous");
            }
        };
        class Local {
            void localMethod() {
            }
        }
    }

    static {
        instances = 0;
    }

    public static class StaticNested {
        int depth;
        static String name;

        public void nestedMethod(Person person) {
        }
    }

    public class Inner {
        public void innerMethod(StaticNested nested) {
        }
    }

    @Override
    public void reset() {
    }
}
