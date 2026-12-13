package com.example;

public abstract class BaseCalculator {
    protected int memory;
    int packageCounter;
    private int secret;
    private final Runnable fieldTask = () -> System.out.println("in a field");
    int hidden;
    public static final int MAX = 100;

    public abstract void reset();

    public native long nativeCall();
}
