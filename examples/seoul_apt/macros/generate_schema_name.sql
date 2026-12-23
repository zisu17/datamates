{#
  폴더에 +schema 를 준 모델은 그 이름을 그대로 스키마로 쓴다(gold, ops).
  dbt 기본값은 «대상 스키마_이름»(silver_gold)이라, 계층 이름이 스키마 이름이 되지 않는다.
#}
{% macro generate_schema_name(custom_schema_name, node) -%}
    {%- if custom_schema_name is none -%}
        {{ target.schema }}
    {%- else -%}
        {{ custom_schema_name | trim }}
    {%- endif -%}
{%- endmacro %}
